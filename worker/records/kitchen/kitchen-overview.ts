import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { roleKeysBasedOn, type Actor } from "../../../shared/access";
import { calendarEventStatuses } from "../../../shared/calendar";
import {
  KITCHEN_OVERVIEW_DAYS,
  kitchenRoles,
  type KitchenLineInput,
  type KitchenOverview,
  type KitchenOverviewRow,
} from "../../../shared/kitchen-overview";
import { mayEditKitchenMenu } from "../../../shared/policy";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";
import { writeAudit } from "../../audit/log";
import type { Db, DbLike } from "../../db/client";
import { events, kitchenMenuLineAssignees, kitchenMenuLines, kitchenMenus, recipes, users } from "../../db/schema";
import { ApiError, forbidden, notFound } from "../../hono";
import { visibleEvents } from "../events/events";

// Kitchen › Overview (FLOW-293): one row per kitchen menu line of every event the
// viewer may open that starts today through the next 14 days (New York time) at
// Negotiation or later, never Lost. Sorted by date, food ready time, event.

// Active Kitchen Lead and Kitchen Staff users, custom roles based on them too
// (FLOW-404).
const kitchenStaff = () =>
  and(
    eq(users.status, "active"),
    eq(users.hasAccount, true),
    isNull(users.archivedAt),
    inArray(users.role, roleKeysBasedOn(kitchenRoles)),
  );

export async function getKitchenOverview(db: DbLike, actor: Actor, now = new Date()): Promise<KitchenOverview> {
  const today = utcToBusinessTime(now).date;
  const from = businessTimeToUtc(today, "00:00");
  const until = businessTimeToUtc(addLocalDays(today, KITCHEN_OVERVIEW_DAYS + 1), "00:00");
  const found = await db
    .select({
      lineId: kitchenMenuLines.id,
      course: kitchenMenuLines.course,
      plannedQuantity: kitchenMenuLines.plannedQuantity,
      notes: kitchenMenuLines.notes,
      progress: kitchenMenuLines.progress,
      createdAt: kitchenMenuLines.createdAt,
      menuItem: recipes.name,
      allergens: recipes.allergens,
      leavesKitchenAt: kitchenMenus.leavesKitchenAt,
      eventId: events.id,
      eventTitle: events.title,
      startsAt: events.startsAt,
      guestCount: events.guestCount,
    })
    .from(kitchenMenuLines)
    .innerJoin(kitchenMenus, eq(kitchenMenus.id, kitchenMenuLines.menuId))
    .innerJoin(events, eq(events.id, kitchenMenus.eventId))
    .innerJoin(recipes, eq(recipes.id, kitchenMenuLines.recipeId))
    .where(
      and(
        isNull(kitchenMenuLines.archivedAt),
        isNull(kitchenMenus.archivedAt),
        isNull(events.archivedAt),
        inArray(events.status, [...calendarEventStatuses]),
        gte(events.startsAt, from),
        lt(events.startsAt, until),
        visibleEvents(actor),
      ),
    )
    .orderBy(asc(events.startsAt), asc(kitchenMenuLines.course), asc(kitchenMenuLines.createdAt), asc(kitchenMenuLines.id));
  const assignees = await assigneesOf(db, found.map((row) => row.lineId));

  const rows: KitchenOverviewRow[] = found.map((row) => {
    const ready = utcToBusinessTime(row.leavesKitchenAt ?? row.startsAt);
    return {
      lineId: row.lineId,
      eventId: row.eventId,
      eventTitle: row.eventTitle,
      date: utcToBusinessTime(row.startsAt).date,
      foodReadyTime: ready.time,
      guestCount: row.guestCount,
      menuItem: row.menuItem,
      course: row.course,
      servingSize: row.plannedQuantity,
      specialRequests: row.notes,
      allergies: row.allergens,
      notes: row.notes,
      assigneeIds: assignees.get(row.lineId) ?? [],
      progress: row.progress,
    };
  });
  // Date, then food ready time, then event; a stable order within an event.
  rows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.foodReadyTime.localeCompare(b.foodReadyTime) ||
      a.eventTitle.localeCompare(b.eventTitle) ||
      a.eventId.localeCompare(b.eventId),
  );

  const assigned = [...new Set(rows.flatMap((row) => row.assigneeIds))];
  const people = await db
    .select({ id: users.id, name: users.name, email: users.email, kitchen: sql<boolean>`${kitchenStaff()}` })
    .from(users)
    .where(assigned.length ? or(kitchenStaff(), inArray(users.id, assigned)) : kitchenStaff());
  const staff = people
    .map((person) => ({ id: person.id, name: person.name || person.email, kitchen: Boolean(person.kitchen) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rows, staff, canEdit: mayEditKitchenMenu(actor) };
}

// Each line's assignees, in the order they were added.
async function assigneesOf(db: DbLike, lineIds: string[]) {
  const result = new Map<string, string[]>();
  if (!lineIds.length) return result;
  const rows = await db
    .select({ lineId: kitchenMenuLineAssignees.lineId, userId: kitchenMenuLineAssignees.userId })
    .from(kitchenMenuLineAssignees)
    .where(and(inArray(kitchenMenuLineAssignees.lineId, lineIds), isNull(kitchenMenuLineAssignees.archivedAt)))
    .orderBy(asc(kitchenMenuLineAssignees.createdAt), asc(kitchenMenuLineAssignees.userId));
  for (const row of rows) result.set(row.lineId, [...(result.get(row.lineId) ?? []), row.userId]);
  return result;
}

// Changes a menu line's Who, Progress or Notes from Kitchen › Overview
// (FLOW-404); anyone who may edit the kitchen menu can. Only kitchen staff can be
// added to Who (someone already on it may stay). Audit-logged.
export async function updateKitchenLine(db: Db, actor: Actor, lineId: string, input: KitchenLineInput) {
  if (!mayEditKitchenMenu(actor)) throw forbidden();
  return db.transaction(async (tx) => {
    const [line] = await tx
      .select({ line: kitchenMenuLines, name: recipes.name })
      .from(kitchenMenuLines)
      .innerJoin(kitchenMenus, eq(kitchenMenus.id, kitchenMenuLines.menuId))
      .innerJoin(events, eq(events.id, kitchenMenus.eventId))
      .innerJoin(recipes, eq(recipes.id, kitchenMenuLines.recipeId))
      .where(and(eq(kitchenMenuLines.id, lineId), isNull(kitchenMenuLines.archivedAt), visibleEvents(actor)))
      .for("update", { of: kitchenMenuLines });
    if (!line) throw notFound("Menu line");
    const before = (await assigneesOf(tx, [lineId])).get(lineId) ?? [];
    let after = before;
    if (input.assigneeIds) {
      const wanted = [...new Set(input.assigneeIds)];
      const added = wanted.filter((id) => !before.includes(id));
      if (added.length) {
        const found = await tx.select({ id: users.id }).from(users).where(and(inArray(users.id, added), kitchenStaff()));
        if (found.length !== added.length)
          throw new ApiError(400, "INVALID_REQUEST", "Choose people on the kitchen staff.");
      }
      const removed = before.filter((id) => !wanted.includes(id));
      if (removed.length)
        await tx
          .delete(kitchenMenuLineAssignees)
          .where(and(eq(kitchenMenuLineAssignees.lineId, lineId), inArray(kitchenMenuLineAssignees.userId, removed)));
      if (added.length)
        await tx
          .insert(kitchenMenuLineAssignees)
          .values(added.map((userId) => ({ lineId, userId, createdBy: actor.userId, updatedBy: actor.userId })))
          .onConflictDoNothing();
      after = [...before.filter((id) => wanted.includes(id)), ...added];
    }
    const progress = input.progress ?? line.line.progress;
    const notes = input.notes !== undefined ? input.notes.trim() : line.line.notes;
    if (progress !== line.line.progress || notes !== line.line.notes)
      await tx
        .update(kitchenMenuLines)
        .set({ progress, notes, updatedBy: actor.userId })
        .where(eq(kitchenMenuLines.id, lineId));
    await writeAudit(tx, actor, {
      entityType: "kitchen_menu_line",
      entityId: lineId,
      action: "update",
      before: { name: line.name, assigneeIds: before, progress: line.line.progress, notes: line.line.notes },
      after: { name: line.name, assigneeIds: after, progress, notes },
    });
    return { lineId, assigneeIds: after, progress, notes };
  });
}

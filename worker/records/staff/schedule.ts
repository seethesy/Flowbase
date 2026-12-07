import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, type SQL } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { defaultDepartment } from "../../../shared/event-staff";
import {
  changeLines,
  changesByPerson,
  defaultRoleTime,
  editsSchedule,
  matchPerson,
  roleChanges,
  TIME_OFF_SUBJECT,
  type PublishResult,
  type RoleState,
  type ScheduleWeek,
  type SchedulePerson,
  type SheetEvent,
  type SheetEventCreate,
  type SheetEventUpdate,
  type SheetRole,
  type SheetRoleUpdate,
  type ShiftRow,
  type StaffingSheet,
  type TimeOff,
  type TimeOffInput,
} from "../../../shared/schedule";
import { addLocalDays, businessTimeToUtc, formatBusinessTime, utcToBusinessTime } from "../../../shared/time";
import { eventInputSchema, type FlowEvent } from "../../../shared/core-records";
import { writeAudit } from "../../audit/log";
import type { Db, DbLike } from "../../db/client";
import { events, eventShifts, eventStaffSlots, staffTimeOff, users, venues } from "../../db/schema";
import { ApiError, notFound } from "../../hono";
import { emitDomainEvent } from "../../jobs/queue";
import { createEvent, getEvent, lockVisibleEvent, updateEvent } from "../events/events";
import { registerApprovalSubject, requestApproval, withdrawApproval } from "../inventory/approvals";
import { assertListLabels } from "../settings/settings";

// Staffing › Schedule. My shifts (FLOW-410) for everyone; the staffing sheet
// (FLOW-617), the week Grid (FLOW-618) and Publish (FLOW-620) for Admin and
// Sales Manager; availability and time off (FLOW-619) for everyone, their own.
// Roles are the events' roster slots (event_staff_slots), so the event's Staff
// section, the sheet, the Grid and My shifts all show the same assignments.
// An assignment is a draft until Publish: My shifts reads the published one.

const startOfDay = (date: string) => businessTimeToUtc(date, "00:00");
const today = () => utcToBusinessTime(new Date()).date;
const dateOf = (instant: Date) => utcToBusinessTime(instant).date;
const clock = (instant: Date) => formatBusinessTime(utcToBusinessTime(instant).time).replace(":00 ", "").replace(" ", "");

// The sheet shows booked events (Closed onward) and internal shifts, plus any
// other event that already has roles (FLOW-617: the staffing plan of booked jobs).
const BOOKED = ["closed", "preparation", "finished"] as const;
// How far back "Show past" reaches.
const PAST_DAYS = 90;

function requireEditor(actor: Actor) {
  if (!editsSchedule(actor)) throw new ApiError(403, "FORBIDDEN", "Only Admins and Sales Managers edit the schedule.");
}

// ---------------------------------------------------------------------------
// My shifts (FLOW-410): the signed-in person's published shifts.

async function shiftRows(db: DbLike, where: SQL | undefined, newestFirst = false): Promise<ShiftRow[]> {
  const rows = await db
    .select({
      id: eventStaffSlots.id,
      shiftId: eventShifts.id,
      eventId: events.id,
      eventName: events.title,
      eventStatus: events.status,
      startsAt: eventShifts.startsAt,
      endsAt: eventShifts.endsAt,
      arrivesAt: events.arrivesAt,
      venue: venues.name,
      address: events.address,
      position: eventStaffSlots.position,
      assigneeId: eventStaffSlots.publishedAssigneeId,
      assigneeName: users.name,
      time: eventStaffSlots.timeText,
      detail: eventStaffSlots.publishedDetail,
    })
    .from(eventStaffSlots)
    .innerJoin(eventShifts, eq(eventShifts.id, eventStaffSlots.shiftId))
    .innerJoin(events, eq(events.id, eventShifts.eventId))
    .leftJoin(venues, eq(venues.id, events.venueId))
    .leftJoin(users, eq(users.id, eventStaffSlots.publishedAssigneeId))
    .where(and(isNull(events.archivedAt), where))
    .orderBy(newestFirst ? desc(eventShifts.startsAt) : asc(eventShifts.startsAt), asc(events.title), asc(eventStaffSlots.sortOrder));
  // Until the next Publish, a person sees the position and time they were told.
  return rows.map(({ detail, ...row }) => ({
    ...row,
    position: detail?.position ?? row.position,
    time: detail ? (row.time ? detail.time : "") : row.time,
    date: dateOf(row.startsAt),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    arrivesAt: row.arrivesAt?.toISOString() ?? null,
    venue: row.venue ?? "",
    assigneeName: row.assigneeId ? (row.assigneeName ?? "") : null,
  }));
}

// From today on (by when the shift ends), or the past ones, newest first. A
// role removed since the last Publish still shows until the next one.
export function listMyShifts(db: DbLike, actor: Actor, options: { past?: boolean } = {}) {
  const dayStart = startOfDay(today());
  return shiftRows(
    db,
    and(eq(eventStaffSlots.publishedAssigneeId, actor.userId), options.past ? lt(eventShifts.endsAt, dayStart) : gte(eventShifts.endsAt, dayStart)),
    options.past,
  );
}

// ---------------------------------------------------------------------------
// Roles: read, with their published state.

type RoleRow = {
  slot: typeof eventStaffSlots.$inferSelect;
  shift: typeof eventShifts.$inferSelect;
  event: Pick<typeof events.$inferSelect, "id" | "title" | "status" | "archivedAt">;
};

const timeLabel = ({ slot, shift }: Pick<RoleRow, "slot" | "shift">) =>
  slot.timeText || `${clock(shift.startsAt)}–${clock(shift.endsAt)}`;

// Who holds the role now, as Publish would tell them; null when no user does or
// the role is gone (removed, its event deleted or Lost).
export function currentState(row: RoleRow): RoleState {
  const gone = row.slot.archivedAt || row.shift.archivedAt || row.event.archivedAt || row.event.status === "lost";
  if (gone || !row.slot.assigneeId) return null;
  return { userId: row.slot.assigneeId, detail: { date: dateOf(row.shift.startsAt), position: row.slot.position, time: timeLabel(row), eventTitle: row.event.title } };
}
const publishedState = (row: RoleRow): RoleState =>
  row.slot.publishedAssigneeId && row.slot.publishedDetail
    ? { userId: row.slot.publishedAssigneeId, detail: row.slot.publishedDetail }
    : null;
const isPending = (row: RoleRow) => roleChanges(publishedState(row), currentState(row)).length > 0;

const roleSelect = {
  slot: eventStaffSlots,
  shift: eventShifts,
  event: { id: events.id, title: events.title, status: events.status, archivedAt: events.archivedAt },
};

async function staffList(db: DbLike): Promise<SchedulePerson[]> {
  const rows = await db.select({ id: users.id, name: users.name, email: users.email }).from(users)
    .where(and(eq(users.status, "active"), isNull(users.archivedAt)))
    .orderBy(asc(users.name));
  return rows.map((row) => ({ id: row.id, name: row.name || row.email }));
}

async function namesOf(db: DbLike, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, ids));
  return new Map(rows.map((row) => [row.id, row.name || row.email]));
}

function toRole(row: RoleRow, names: Map<string, string>): SheetRole {
  const { slot, shift } = row;
  return {
    id: slot.id,
    eventId: row.event.id,
    position: slot.position,
    assigneeId: slot.assigneeId,
    personName: slot.personName,
    name: slot.assigneeId ? (names.get(slot.assigneeId) ?? "") : slot.personName,
    time: slot.timeText,
    date: dateOf(shift.startsAt),
    pending: isPending(row),
  };
}

// Roles that Publish has to look at: upcoming ones that someone holds now or
// held when last published.
async function publishCandidates(db: DbLike, forUpdate = false) {
  const query = db.select(roleSelect).from(eventStaffSlots)
    .innerJoin(eventShifts, eq(eventShifts.id, eventStaffSlots.shiftId))
    .innerJoin(events, eq(events.id, eventShifts.eventId))
    .where(and(
      gte(eventShifts.endsAt, startOfDay(today())),
      or(isNotNull(eventStaffSlots.publishedAssigneeId),
        and(isNotNull(eventStaffSlots.assigneeId), isNull(eventStaffSlots.archivedAt))),
    ));
  return forUpdate ? query.for("update", { of: eventStaffSlots }) : query;
}

export async function unpublishedCount(db: DbLike) {
  return (await publishCandidates(db)).filter(isPending).length;
}

async function timeOffBetween(db: DbLike, from: string, to: string, userId?: string): Promise<TimeOff[]> {
  const rows = await db.select({ entry: staffTimeOff, name: users.name, email: users.email }).from(staffTimeOff)
    .innerJoin(users, eq(users.id, staffTimeOff.userId))
    .where(and(isNull(staffTimeOff.archivedAt), lte(staffTimeOff.fromDate, to), gte(staffTimeOff.toDate, from),
      userId ? eq(staffTimeOff.userId, userId) : undefined))
    .orderBy(asc(staffTimeOff.fromDate));
  return rows.map(({ entry, name, email }) => ({
    id: entry.id, userId: entry.userId, userName: name || email, kind: entry.kind,
    from: entry.fromDate, to: entry.toDate, note: entry.note, status: entry.status,
  }));
}

// ---------------------------------------------------------------------------
// The staffing sheet (FLOW-617).

export async function staffingSheet(db: DbLike, actor: Actor, options: { past?: boolean } = {}): Promise<StaffingSheet> {
  requireEditor(actor);
  const from = options.past ? addLocalDays(today(), -PAST_DAYS) : today();
  const rows = await db.select({ event: events }).from(events)
    .where(and(isNull(events.archivedAt), ne(events.status, "lost"), gte(events.startsAt, startOfDay(from))))
    .orderBy(asc(events.startsAt), asc(events.title));
  const eventIds = rows.map((row) => row.event.id);
  const roles = eventIds.length ? await db.select(roleSelect).from(eventStaffSlots)
    .innerJoin(eventShifts, eq(eventShifts.id, eventStaffSlots.shiftId))
    .innerJoin(events, eq(events.id, eventShifts.eventId))
    .where(and(inArray(events.id, eventIds), isNull(eventStaffSlots.archivedAt), isNull(eventShifts.archivedAt)))
    .orderBy(asc(eventShifts.startsAt), asc(eventStaffSlots.sortOrder), asc(eventStaffSlots.createdAt)) : [];
  const names = await namesOf(db, [...new Set(roles.flatMap((row) => row.slot.assigneeId ? [row.slot.assigneeId] : []))]);
  const byEvent = new Map<string, SheetRole[]>();
  for (const row of roles) byEvent.set(row.event.id, [...(byEvent.get(row.event.id) ?? []), toRole(row, names)]);
  const shown: SheetEvent[] = rows
    .filter(({ event }) => (BOOKED as readonly string[]).includes(event.status) || event.internal || byEvent.has(event.id))
    .map(({ event }) => ({
      id: event.id,
      title: event.title,
      date: dateOf(event.startsAt),
      status: event.status,
      internal: event.internal,
      phases: event.staffingPhases,
      notes: event.staffingNotes,
      roles: byEvent.get(event.id) ?? [],
    }));
  const last = shown.at(-1)?.date ?? from;
  return {
    canEdit: true,
    staff: await staffList(db),
    events: shown,
    timeOff: (await timeOffBetween(db, from, last)).filter((entry) => entry.status === "approved"),
    unpublished: await unpublishedCount(db),
  };
}

async function sheetEvent(db: Db, actor: Actor, eventId: string): Promise<SheetEvent> {
  const sheet = await staffingSheet(db, actor, { past: true });
  const found = sheet.events.find((event) => event.id === eventId);
  if (found) return found;
  // Older than the past window or not shown: answer with the row anyway.
  const [event] = await db.select().from(events).where(eq(events.id, eventId));
  if (!event) throw notFound("Event");
  return { id: event.id, title: event.title, date: dateOf(event.startsAt), status: event.status, internal: event.internal,
    phases: event.staffingPhases, notes: event.staffingNotes, roles: [] };
}

// + Add event: a minimal, booked event (Closed: a confirmed job, not a lead),
// with no phases or roles (Developer, 2026-12-06). Internal shifts are events too.
export async function addSheetEvent(db: Db, actor: Actor, input: SheetEventCreate & { internal: boolean }) {
  requireEditor(actor);
  const created = await createEvent(db, actor, eventInputSchema.parse({
    title: input.title, date: input.date, startTime: "09:00", status: "closed",
  }));
  if (input.internal) await db.update(events).set({ internal: true, updatedBy: actor.userId }).where(eq(events.id, created.id));
  return sheetEvent(db, actor, created.id);
}

// The event's own form input, so a title or date change goes through the
// ordinary event save (audit, planning, holds).
export function eventInputOf(event: FlowEvent) {
  return {
    title: event.title, date: event.date, startTime: event.startTime, endTime: event.endTime,
    clientId: event.client?.id ?? null, pocContactId: event.pocContactId, venueId: event.venue?.id ?? null,
    address: event.address, areas: event.areas.map((area) => area.name), eventType: event.eventType,
    serviceType: event.serviceType, foodServiceStyle: event.foodServiceStyle, guestCount: event.guestCount,
    servingsCount: event.servingsCount, assignedSalespersonId: event.assignedSalespersonId, dressCode: event.dressCode,
    timeNote: event.timeNote, arrivalTime: event.arrivalTime, transportationNotes: event.transportationNotes,
    internalNotes: event.internalNotes, paymentMethod: event.paymentMethod, status: event.status, updatedAt: event.updatedAt,
  };
}

export async function updateSheetEvent(db: Db, actor: Actor, eventId: string, input: SheetEventUpdate) {
  requireEditor(actor);
  const current = await getEvent(db, actor, eventId);
  if ((input.title !== undefined && input.title !== current.title) || (input.date !== undefined && input.date !== current.date)) {
    await updateEvent(db, actor, eventId, { ...eventInputOf(current), title: input.title ?? current.title, date: input.date ?? current.date });
    // A new date moves the event's shifts by the same number of days, so its
    // roles stay on the event's day.
    if (input.date && input.date !== current.date) {
      const days = Math.round((Date.parse(input.date) - Date.parse(current.date)) / 86_400_000);
      const shifts = await db.select().from(eventShifts).where(and(eq(eventShifts.eventId, eventId), isNull(eventShifts.archivedAt)));
      for (const shift of shifts) {
        const move = (instant: Date) => { const { date, time } = utcToBusinessTime(instant); return businessTimeToUtc(addLocalDays(date, days), time); };
        await db.update(eventShifts).set({ startsAt: move(shift.startsAt), endsAt: move(shift.endsAt), updatedBy: actor.userId })
          .where(eq(eventShifts.id, shift.id));
      }
    }
  }
  const sheetFields = {
    ...(input.internal !== undefined && { internal: input.internal }),
    ...(input.phases !== undefined && { staffingPhases: input.phases }),
    ...(input.notes !== undefined && { staffingNotes: input.notes }),
  };
  if (Object.keys(sheetFields).length)
    await db.transaction(async (tx) => {
      const before = await lockVisibleEvent(tx, actor, eventId);
      await tx.update(events).set({ ...sheetFields, updatedBy: actor.userId }).where(eq(events.id, eventId));
      await writeAudit(tx, actor, {
        entityType: "event", entityId: eventId, action: "update",
        before: { internal: before.internal, staffingPhases: before.staffingPhases.join("\n"), staffingNotes: before.staffingNotes },
        after: {
          internal: input.internal ?? before.internal,
          staffingPhases: (input.phases ?? before.staffingPhases).join("\n"),
          staffingNotes: input.notes ?? before.staffingNotes,
        },
      });
    });
  return sheetEvent(db, actor, eventId);
}

const slotSnapshot = (row: typeof eventStaffSlots.$inferSelect) => ({
  shiftId: row.shiftId,
  position: row.position,
  department: row.department,
  assigneeId: row.assigneeId,
  personName: row.personName,
  timeText: row.timeText,
  archivedAt: row.archivedAt?.toISOString() ?? null,
});

// The shift sheet roles go on: the event's event-day shift, else its first; an
// event with none gets an event-day shift from its start to its end (or four
// hours when it has no end).
async function sheetShift(tx: DbLike, actor: Actor, eventId: string) {
  const shifts = await tx.select().from(eventShifts)
    .where(and(eq(eventShifts.eventId, eventId), isNull(eventShifts.archivedAt)))
    .orderBy(asc(eventShifts.startsAt));
  const found = shifts.find((shift) => shift.kind === "event_day") ?? shifts[0];
  if (found) return found;
  const [event] = await tx.select().from(events).where(eq(events.id, eventId));
  const endsAt = event.endsAt && event.endsAt > event.startsAt ? event.endsAt : new Date(event.startsAt.getTime() + 4 * 3_600_000);
  const [shift] = await tx.insert(eventShifts).values({
    eventId, kind: "event_day", startsAt: event.startsAt, endsAt, createdBy: actor.userId, updatedBy: actor.userId,
  }).returning();
  await writeAudit(tx, actor, { entityType: "event_shift", entityId: shift.id, action: "create", before: null,
    after: { eventId, kind: shift.kind, startsAt: shift.startsAt.toISOString(), endsAt: shift.endsAt.toISOString() } });
  return shift;
}

// + Add role: an open role whose time runs from the first phase's first time to
// the last phase's last time (blank when none can be read).
export async function addSheetRole(db: Db, actor: Actor, eventId: string, position: string) {
  requireEditor(actor);
  await db.transaction(async (tx) => {
    const event = await lockVisibleEvent(tx, actor, eventId);
    await assertListLabels(tx, "staff_position", [position]);
    const shift = await sheetShift(tx, actor, eventId);
    const existing = await tx.select({ sortOrder: eventStaffSlots.sortOrder }).from(eventStaffSlots).where(eq(eventStaffSlots.shiftId, shift.id));
    const [row] = await tx.insert(eventStaffSlots).values({
      shiftId: shift.id, position, department: defaultDepartment(position),
      timeText: defaultRoleTime(event.staffingPhases),
      sortOrder: Math.max(-1, ...existing.map((slot) => slot.sortOrder)) + 1,
      createdBy: actor.userId, updatedBy: actor.userId,
    }).returning();
    await writeAudit(tx, actor, { entityType: "event_staff_slot", entityId: row.id, action: "create", before: null, after: slotSnapshot(row) });
  });
  return sheetEvent(db, actor, eventId);
}

async function lockRole(tx: DbLike, roleId: string) {
  const [row] = await tx.select({ slot: eventStaffSlots, eventId: eventShifts.eventId }).from(eventStaffSlots)
    .innerJoin(eventShifts, eq(eventShifts.id, eventStaffSlots.shiftId))
    .where(and(eq(eventStaffSlots.id, roleId), isNull(eventStaffSlots.archivedAt), isNull(eventShifts.archivedAt)))
    .for("update", { of: eventStaffSlots });
  if (!row) throw notFound("Role");
  return row;
}

// Edits a role from the sheet or the Grid. No double-booking check (Art,
// 2026-12-06), and no notice: the change waits for Publish (FLOW-620).
export async function updateRole(db: Db, actor: Actor, roleId: string, input: SheetRoleUpdate) {
  requireEditor(actor);
  const eventId = await db.transaction(async (tx) => {
    const { slot: before, eventId } = await lockRole(tx, roleId);
    await lockVisibleEvent(tx, actor, eventId);
    const changes: Partial<typeof eventStaffSlots.$inferInsert> = {};
    if (input.position !== undefined && input.position !== before.position) {
      await assertListLabels(tx, "staff_position", [input.position], [before.position]);
      changes.position = input.position;
    }
    if (input.time !== undefined) changes.timeText = input.time;
    if (input.person !== undefined) {
      const person = matchPerson(input.person, await staffList(tx));
      changes.assigneeId = person?.id ?? null;
      changes.personName = person ? "" : input.person.trim();
    }
    if (input.assigneeId !== undefined) {
      if (input.assigneeId && !(await staffList(tx)).some((person) => person.id === input.assigneeId))
        throw new ApiError(400, "INVALID_REQUEST", "Choose an active staff member.");
      changes.assigneeId = input.assigneeId;
      // Assigning a user replaces a typed name; opening the role keeps it.
      if (input.assigneeId) changes.personName = "";
    }
    if (!Object.keys(changes).length) return eventId;
    const [after] = await tx.update(eventStaffSlots).set({ ...changes, updatedBy: actor.userId })
      .where(eq(eventStaffSlots.id, roleId)).returning();
    await writeAudit(tx, actor, { entityType: "event_staff_slot", entityId: roleId, action: "update", before: slotSnapshot(before), after: slotSnapshot(after) });
    return eventId;
  });
  return sheetEvent(db, actor, eventId);
}

export async function removeRole(db: Db, actor: Actor, roleId: string) {
  requireEditor(actor);
  const eventId = await db.transaction(async (tx) => {
    const { slot: before, eventId } = await lockRole(tx, roleId);
    await lockVisibleEvent(tx, actor, eventId);
    const [after] = await tx.update(eventStaffSlots).set({ archivedAt: new Date(), updatedBy: actor.userId })
      .where(eq(eventStaffSlots.id, roleId)).returning();
    await writeAudit(tx, actor, { entityType: "event_staff_slot", entityId: roleId, action: "archive", before: slotSnapshot(before), after: slotSnapshot(after) });
    return eventId;
  });
  return sheetEvent(db, actor, eventId);
}

// ---------------------------------------------------------------------------
// The week Grid (FLOW-618): Monday to Sunday.

export const weekStart = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addLocalDays(date, -((day + 6) % 7));
};

export async function scheduleWeek(db: DbLike, actor: Actor, from?: string): Promise<ScheduleWeek> {
  requireEditor(actor);
  const start = weekStart(from ?? today());
  const days = Array.from({ length: 7 }, (_, i) => addLocalDays(start, i));
  const rows = await db.select(roleSelect).from(eventStaffSlots)
    .innerJoin(eventShifts, eq(eventShifts.id, eventStaffSlots.shiftId))
    .innerJoin(events, eq(events.id, eventShifts.eventId))
    .where(and(isNull(eventStaffSlots.archivedAt), isNull(eventShifts.archivedAt), isNull(events.archivedAt), ne(events.status, "lost"),
      gte(eventShifts.startsAt, startOfDay(start)), lt(eventShifts.startsAt, startOfDay(addLocalDays(start, 7)))))
    .orderBy(asc(eventShifts.startsAt), asc(events.title), asc(eventStaffSlots.sortOrder));
  const names = await namesOf(db, [...new Set(rows.flatMap((row) => row.slot.assigneeId ? [row.slot.assigneeId] : []))]);
  return {
    canEdit: true,
    from: start,
    days,
    staff: await staffList(db),
    roles: rows.map((row) => ({ ...toRole(row, names), eventTitle: row.event.title })),
    timeOff: (await timeOffBetween(db, start, days[6])).filter((entry) => entry.status === "approved"),
    unpublished: await unpublishedCount(db),
  };
}

// ---------------------------------------------------------------------------
// Publish (FLOW-620): each affected person gets one notification listing their
// new, changed and removed shifts; then what they were told is the published
// state. Nothing changed: nobody is notified.

export async function publishSchedule(db: Db, actor: Actor): Promise<PublishResult> {
  requireEditor(actor);
  return db.transaction(async (tx) => {
    const rows = (await publishCandidates(tx, true)).filter(isPending);
    const byPerson = changesByPerson(rows.map((row) => ({ published: publishedState(row), current: currentState(row) })));
    for (const [userId, changes] of byPerson)
      await emitDomainEvent(tx, {
        name: "event.staff_assigned",
        entityId: userId,
        data: { userId, published: true, lines: changeLines(changes), actorId: actor.userId },
      });
    for (const row of rows) {
      const current = currentState(row);
      await tx.update(eventStaffSlots).set({
        publishedAssigneeId: current?.userId ?? null,
        publishedDetail: current?.detail ?? null,
      }).where(eq(eventStaffSlots.id, row.slot.id));
    }
    return { notified: byPerson.size, published: rows.length };
  });
}

// The roster's "notify removed staff" sends its notice at once; the removal is
// then published for that role, so Publish doesn't repeat it.
export async function markRemovalPublished(tx: DbLike, slotIds: string[]) {
  if (!slotIds.length) return;
  await tx.update(eventStaffSlots).set({ publishedAssigneeId: null, publishedDetail: null }).where(inArray(eventStaffSlots.id, slotIds));
}

// ---------------------------------------------------------------------------
// Availability and time off (FLOW-619). A person marks their own days; a time
// off request goes to Admin through the approvals engine.

registerApprovalSubject(TIME_OFF_SUBJECT, {
  approverRole: "admin",
  onApproved: async (tx, _actor, request) => {
    await tx.update(staffTimeOff).set({ status: "approved" }).where(eq(staffTimeOff.id, request.subjectId));
  },
  onRejected: async (tx, _actor, request) => {
    await tx.update(staffTimeOff).set({ status: "declined" }).where(eq(staffTimeOff.id, request.subjectId));
  },
  onWithdrawn: async (tx, _actor, request) => {
    await tx.update(staffTimeOff).set({ status: "withdrawn" }).where(eq(staffTimeOff.id, request.subjectId));
  },
});

// Admin and Sales Manager see everyone's; anyone else only their own.
export async function listTimeOff(db: DbLike, actor: Actor, options: { all?: boolean } = {}) {
  const everyone = options.all && editsSchedule(actor);
  if (options.all && !everyone) throw new ApiError(403, "FORBIDDEN", "Only Admins and Sales Managers see everyone's time off.");
  return timeOffBetween(db, addLocalDays(today(), -PAST_DAYS), "9999-12-31", everyone ? undefined : actor.userId);
}

const span = (from: string, to: string) => from === to ? from : `${from} to ${to}`;

export async function addTimeOff(db: Db, actor: Actor, input: TimeOffInput & { note: string }) {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(staffTimeOff).values({
      userId: actor.userId, kind: input.kind, fromDate: input.from, toDate: input.to, note: input.note,
      status: input.kind === "unavailable" ? "approved" : "pending",
      createdBy: actor.userId, updatedBy: actor.userId,
    }).returning();
    if (input.kind === "request") {
      const [me] = await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, actor.userId));
      const approvalId = await requestApproval(tx, actor, {
        subjectType: TIME_OFF_SUBJECT, subjectId: row.id,
        summary: `Time off for ${me?.name || me?.email || "staff"}: ${span(input.from, input.to)}${input.note ? ` (${input.note})` : ""}`,
        link: "/staffing/schedule",
      });
      await tx.update(staffTimeOff).set({ approvalId }).where(eq(staffTimeOff.id, row.id));
    }
    await writeAudit(tx, actor, { entityType: "staff_time_off", entityId: row.id, action: "create", before: null,
      after: { kind: row.kind, from: row.fromDate, to: row.toDate, note: row.note, status: row.status } });
    return (await timeOffBetween(tx, row.fromDate, row.toDate, actor.userId)).find((entry) => entry.id === row.id)!;
  });
}

// Removes one's own mark or request; a pending request is withdrawn too.
export async function removeTimeOff(db: Db, actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(staffTimeOff)
      .where(and(eq(staffTimeOff.id, id), eq(staffTimeOff.userId, actor.userId), isNull(staffTimeOff.archivedAt))).for("update");
    if (!row) throw notFound("Time off");
    if (row.status === "pending" && row.approvalId) await withdrawApproval(tx, actor, row.approvalId);
    await tx.update(staffTimeOff).set({ archivedAt: new Date(), updatedBy: actor.userId }).where(eq(staffTimeOff.id, id));
    await writeAudit(tx, actor, { entityType: "staff_time_off", entityId: id, action: "archive",
      before: { status: row.status, archivedAt: null }, after: { status: row.status, archivedAt: new Date().toISOString() } });
  });
}

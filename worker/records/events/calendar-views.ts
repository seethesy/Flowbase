import { and, eq, isNull, isNotNull } from "drizzle-orm";
import { roles, type Actor, type Role } from "../../../shared/access";
import {
  builtInCalendarView,
  calendarFilterSchema,
  type CalendarFilter,
  type CalendarViews,
} from "../../../shared/calendar";
import type { DbLike } from "../../db/client";
import { calendarViews } from "../../db/schema";
import { can } from "../../policy";

// Calendar default views (FLOW-66). A person's own saved filters win over the
// Admin's default for their role, which wins over the role's built-in default.
// Like saved task views, a person's own view isn't audited.

// A view saved by an older version keeps only what still parses.
const parse = (filter: unknown): CalendarFilter =>
  calendarFilterSchema.catch(calendarFilterSchema.parse({})).parse(filter);

const live = isNull(calendarViews.archivedAt);

export async function getCalendarViews(db: DbLike, actor: Actor): Promise<CalendarViews> {
  const [mine] = await db
    .select({ filter: calendarViews.filter })
    .from(calendarViews)
    .where(and(live, eq(calendarViews.userId, actor.userId)));
  const roleRows = await db
    .select({ role: calendarViews.role, filter: calendarViews.filter })
    .from(calendarViews)
    .where(and(live, isNotNull(calendarViews.role)));
  const byRole = new Map(roleRows.map((row) => [row.role as Role, parse(row.filter)]));
  const roleView = byRole.get(actor.role);
  return {
    view: mine ? parse(mine.filter) : (roleView ?? builtInCalendarView(actor.role)),
    source: mine ? "mine" : roleView ? "role" : "built_in",
    roles: can(actor, "settings.manage")
      ? (Object.fromEntries(roles.map((role) => [role, byRole.get(role) ?? null])) as CalendarViews["roles"])
      : null,
  };
}

// Archive the live row, then write the new one: the unique indexes allow one
// live row per person and per role.
async function replace(db: DbLike, actor: Actor, owner: { userId: string } | { role: Role }, filter: CalendarFilter | null) {
  const match = "userId" in owner ? eq(calendarViews.userId, owner.userId) : eq(calendarViews.role, owner.role);
  await db.transaction(async (tx) => {
    await tx
      .update(calendarViews)
      .set({ archivedAt: new Date(), updatedBy: actor.userId })
      .where(and(live, match));
    if (filter)
      await tx.insert(calendarViews).values({
        ...("userId" in owner ? { userId: owner.userId } : { role: owner.role }),
        filter,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
  });
}

// Save (or, with null, forget) the viewer's own view.
export async function saveMyCalendarView(db: DbLike, actor: Actor, filter: CalendarFilter | null) {
  await replace(db, actor, { userId: actor.userId }, filter);
  return getCalendarViews(db, actor);
}

// Set (or, with null, clear) a role's default. The route checks settings.manage.
export async function saveRoleCalendarView(db: DbLike, actor: Actor, role: Role, filter: CalendarFilter | null) {
  await replace(db, actor, { role }, filter);
  return getCalendarViews(db, actor);
}

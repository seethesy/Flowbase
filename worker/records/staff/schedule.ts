import { and, asc, desc, eq, gte, isNull, lt, type SQL } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";
import { ALL_SHIFTS_DEFAULT_DAYS, ALL_SHIFTS_MAX_DAYS, seesAllShifts, type ShiftRow } from "../../../shared/schedule";
import type { DbLike } from "../../db/client";
import { events, eventShifts, eventStaffSlots, users, venues } from "../../db/schema";
import { ApiError } from "../../hono";

// Staffing › Schedule (FLOW-410). Rows are read-only here: assignments change
// on the event's Staff section.

const startOfDay = (date: string) => businessTimeToUtc(date, "00:00");
const today = () => utcToBusinessTime(new Date()).date;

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
      assigneeId: eventStaffSlots.assigneeId,
      assigneeName: users.name,
    })
    .from(eventStaffSlots)
    .innerJoin(eventShifts, eq(eventShifts.id, eventStaffSlots.shiftId))
    .innerJoin(events, eq(events.id, eventShifts.eventId))
    .leftJoin(venues, eq(venues.id, events.venueId))
    .leftJoin(users, eq(users.id, eventStaffSlots.assigneeId))
    .where(and(isNull(eventStaffSlots.archivedAt), isNull(eventShifts.archivedAt), isNull(events.archivedAt), where))
    .orderBy(newestFirst ? desc(eventShifts.startsAt) : asc(eventShifts.startsAt), asc(events.title), asc(eventStaffSlots.sortOrder));
  return rows.map((row) => ({
    ...row,
    date: utcToBusinessTime(row.startsAt).date,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    arrivesAt: row.arrivesAt?.toISOString() ?? null,
    venue: row.venue ?? "",
    assigneeName: row.assigneeId ? (row.assigneeName ?? "") : null,
  }));
}

// My shifts: the signed-in person's, from today on (by when the shift ends),
// or the past ones, newest first.
export function listMyShifts(db: DbLike, actor: Actor, options: { past?: boolean } = {}) {
  const dayStart = startOfDay(today());
  return shiftRows(
    db,
    and(eq(eventStaffSlots.assigneeId, actor.userId), options.past ? lt(eventShifts.endsAt, dayStart) : gte(eventShifts.endsAt, dayStart)),
    options.past,
  );
}

// All shifts: every slot, assigned or open, starting within [from, to] (local
// dates). Admin and Sales Manager only (FLOW-410 A1).
export function listAllShifts(db: DbLike, actor: Actor, range: { from?: string; to?: string } = {}) {
  if (!seesAllShifts(actor)) throw new ApiError(403, "FORBIDDEN", "Only Admins and Sales Managers see every shift.");
  const from = range.from ?? today();
  const to = range.to ?? addLocalDays(from, ALL_SHIFTS_DEFAULT_DAYS);
  if (from > to) throw new ApiError(400, "INVALID_REQUEST", "Choose a valid date range.");
  if (addLocalDays(from, ALL_SHIFTS_MAX_DAYS) < to)
    throw new ApiError(400, "INVALID_REQUEST", `Choose a range of ${ALL_SHIFTS_MAX_DAYS} days or less.`);
  return shiftRows(db, and(gte(eventShifts.startsAt, startOfDay(from)), lt(eventShifts.startsAt, startOfDay(addLocalDays(to, 1)))));
}

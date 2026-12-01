import { z } from "zod";
import type { Actor } from "./access";
import { eventStatuses } from "./core-records";
import { id, localDate, timestamp } from "./schema-primitives";

// Staffing › Schedule (FLOW-410): shifts from event staff assignments
// (event_shifts and their event_staff_slots). My shifts are the signed-in
// person's; All shifts are every slot in a date range, open ones included.
export const shiftRowSchema = z.object({
  // The staffing slot: one position on one shift.
  id,
  shiftId: id,
  eventId: id,
  eventName: z.string(),
  eventStatus: z.enum(eventStatuses),
  // The shift's day in business time (America/New_York), YYYY-MM-DD.
  date: localDate,
  startsAt: timestamp,
  endsAt: timestamp,
  // The event's venue arrival (call) time, if set (FLOW-140).
  arrivesAt: timestamp.nullable(),
  venue: z.string(),
  address: z.string(),
  position: z.string(),
  // Null: the slot is open.
  assigneeId: id.nullable(),
  assigneeName: z.string().nullable(),
});
export type ShiftRow = z.infer<typeof shiftRowSchema>;

// All shifts: Admin and Sales Manager (A1); other roles through role
// permissions later. A custom role acts as its based-on role (FLOW-393).
export const ALL_SHIFTS_ROLES = ["admin", "sales_manager"] as const;
export const seesAllShifts = (actor: Pick<Actor, "role"> | null | undefined) =>
  actor != null && (ALL_SHIFTS_ROLES as readonly string[]).includes(actor.role);

// The All shifts range: today to 30 days out unless asked; at most 400 days.
export const ALL_SHIFTS_DEFAULT_DAYS = 30;
export const ALL_SHIFTS_MAX_DAYS = 400;

import {
  publishResultSchema,
  scheduleWeekSchema,
  sheetEventSchema,
  shiftRowSchema,
  staffingSheetSchema,
  timeOffSchema,
  type SheetEventCreate,
  type SheetEventUpdate,
  type SheetRoleUpdate,
  type TimeOffInput,
} from "../../shared/schedule";
import { z } from "zod";
import { query, request, requestOrNone } from "./core";

// Staffing › Schedule: My shifts (FLOW-410), the staffing sheet (FLOW-617), the
// week Grid (FLOW-618), time off (FLOW-619) and Publish (FLOW-620). Sheet edits
// answer with the event's row.
const role = (id: string, action = "") => `/api/schedule/sheet/roles/${encodeURIComponent(id)}${action && `/${action}`}`;
const sheetEvent = (id: string, action = "") => `/api/schedule/sheet/events/${encodeURIComponent(id)}${action && `/${action}`}`;
export const scheduleApi = {
  myShifts: (past = false) => request(shiftRowSchema.array(), `/api/schedule/my-shifts${query({ past: past ? "1" : undefined })}`),
  sheet: (past = false) => request(staffingSheetSchema, `/api/schedule/sheet${query({ past: past ? "1" : undefined })}`),
  addEvent: (input: SheetEventCreate) => request(sheetEventSchema, "/api/schedule/sheet/events", "POST", input),
  updateEvent: (id: string, input: SheetEventUpdate) => request(sheetEventSchema, sheetEvent(id), "PATCH", input),
  addRole: (eventId: string, position: string) => request(sheetEventSchema, sheetEvent(eventId, "roles"), "POST", { position }),
  updateRole: (id: string, input: SheetRoleUpdate) => request(sheetEventSchema, role(id), "PATCH", input),
  removeRole: (id: string) => request(sheetEventSchema, role(id, "archive"), "POST"),
  week: (from?: string) => request(scheduleWeekSchema, `/api/schedule/week${query({ from })}`),
  unpublished: () => request(z.object({ count: z.number().int() }), "/api/schedule/unpublished"),
  publish: () => request(publishResultSchema, "/api/schedule/publish", "POST"),
  timeOff: (all = false) => request(timeOffSchema.array(), `/api/schedule/time-off${query({ all: all ? "1" : undefined })}`),
  addTimeOff: (input: TimeOffInput) => request(timeOffSchema, "/api/schedule/time-off", "POST", input),
  removeTimeOff: (id: string) => requestOrNone(z.unknown(), `/api/schedule/time-off/${encodeURIComponent(id)}/archive`, "POST"),
};

import { shiftRowSchema } from "../../shared/schedule";
import { query, request } from "./core";

// Staffing › Schedule (FLOW-410).
export const scheduleApi = {
  myShifts: (past = false) => request(shiftRowSchema.array(), `/api/schedule/my-shifts${query({ past: past ? "1" : undefined })}`),
  allShifts: (range: { from?: string; to?: string }) => request(shiftRowSchema.array(), `/api/schedule/all-shifts${query(range)}`),
};

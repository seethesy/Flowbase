import { Hono } from "hono";
import { localDate } from "../../../shared/schema-primitives";
import { requirePermission } from "../../auth";
import { ApiError, recordRunner, type AppEnv, type RunWithDb } from "../../hono";
import { listAllShifts, listMyShifts } from "../../records/staff/schedule";

// Staffing › Schedule (FLOW-410), mounted at /api/schedule.
export function scheduleRoutes(options: { withDb?: RunWithDb }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  // My shifts: everyone who can see the directory. ?past=1 for past shifts.
  routes.get("/my-shifts", requirePermission("staff.read"), async (c) =>
    c.json(await record(c, (db, actor) => listMyShifts(db, actor, { past: c.req.query("past") === "1" }))));
  // All shifts: Admin and Sales Manager (refused for everyone else).
  routes.get("/all-shifts", requirePermission("staff.read"), async (c) => {
    const from = c.req.query("from");
    const to = c.req.query("to");
    for (const value of [from, to])
      if (value !== undefined && !localDate.safeParse(value).success)
        throw new ApiError(400, "INVALID_REQUEST", "Choose a valid date range.");
    return c.json(await record(c, (db, actor) => listAllShifts(db, actor, { from, to })));
  });
  return routes;
}

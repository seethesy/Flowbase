import { Hono } from "hono";
import { localDate } from "../../../shared/schema-primitives";
import {
  sheetEventCreateSchema,
  sheetEventUpdateSchema,
  sheetRoleCreateSchema,
  sheetRoleUpdateSchema,
  editsSchedule,
  timeOffInputSchema,
} from "../../../shared/schedule";
import { requirePermission } from "../../auth";
import { ApiError, idParam, parseBody, queryParam, recordRunner, type AppEnv, type RunWithDb } from "../../hono";
import {
  addSheetEvent,
  addSheetRole,
  addTimeOff,
  listMyShifts,
  listTimeOff,
  publishSchedule,
  removeRole,
  removeTimeOff,
  scheduleWeek,
  staffingSheet,
  updateRole,
  unpublishedCount,
  updateSheetEvent,
} from "../../records/staff/schedule";

// Staffing › Schedule, mounted at /api/schedule. My shifts and one's own time
// off for everyone who can see the directory; the sheet, the Grid and Publish
// for Admin and Sales Manager (the record functions refuse everyone else).
export function scheduleRoutes(options: { withDb?: RunWithDb }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  // My shifts (FLOW-410). ?past=1 for past shifts.
  routes.get("/my-shifts", requirePermission("staff.read"), async (c) =>
    c.json(await record(c, (db, actor) => listMyShifts(db, actor, { past: c.req.query("past") === "1" }))));

  // The staffing sheet (FLOW-617). ?past=1 adds the last 90 days.
  routes.get("/sheet", requirePermission("staff.read"), async (c) =>
    c.json(await record(c, (db, actor) => staffingSheet(db, actor, { past: c.req.query("past") === "1" }))));
  routes.post("/sheet/events", requirePermission("events.write"), async (c) => {
    const input = await parseBody(c, sheetEventCreateSchema);
    return c.json(await record(c, (db, actor) => addSheetEvent(db, actor, input)), 201);
  });
  routes.patch("/sheet/events/:id", requirePermission("events.write"), async (c) => {
    const id = idParam(c, "Event");
    const input = await parseBody(c, sheetEventUpdateSchema);
    return c.json(await record(c, (db, actor) => updateSheetEvent(db, actor, id, input)));
  });
  routes.post("/sheet/events/:id/roles", requirePermission("events.write"), async (c) => {
    const id = idParam(c, "Event");
    const input = await parseBody(c, sheetRoleCreateSchema);
    return c.json(await record(c, (db, actor) => addSheetRole(db, actor, id, input.position)), 201);
  });
  routes.patch("/sheet/roles/:id", requirePermission("events.write"), async (c) => {
    const id = idParam(c, "Role");
    const input = await parseBody(c, sheetRoleUpdateSchema);
    return c.json(await record(c, (db, actor) => updateRole(db, actor, id, input)));
  });
  routes.post("/sheet/roles/:id/archive", requirePermission("events.write"), async (c) => {
    const id = idParam(c, "Role");
    return c.json(await record(c, (db, actor) => removeRole(db, actor, id)));
  });

  // The week Grid (FLOW-618). ?from=<any day of the week>.
  routes.get("/week", requirePermission("staff.read"), async (c) => {
    const from = queryParam(c, "from");
    if (from !== undefined && !localDate.safeParse(from).success) throw new ApiError(400, "INVALID_REQUEST", "Choose a valid week.");
    return c.json(await record(c, (db, actor) => scheduleWeek(db, actor, from)));
  });

  // Publish (FLOW-620): how many roles changed since the last one, and Publish.
  routes.get("/unpublished", requirePermission("staff.read"), async (c) =>
    c.json(await record(c, async (db, actor) => {
      if (!editsSchedule(actor)) throw new ApiError(403, "FORBIDDEN", "Only Admins and Sales Managers publish the schedule.");
      return { count: await unpublishedCount(db) };
    })));
  routes.post("/publish", requirePermission("events.write"), async (c) =>
    c.json(await record(c, (db, actor) => publishSchedule(db, actor))));

  // Availability and time off (FLOW-619). ?all=1: everyone's (Admin, Sales Manager).
  routes.get("/time-off", requirePermission("staff.read"), async (c) =>
    c.json(await record(c, (db, actor) => listTimeOff(db, actor, { all: c.req.query("all") === "1" }))));
  routes.post("/time-off", requirePermission("staff.read"), async (c) => {
    const input = await parseBody(c, timeOffInputSchema);
    return c.json(await record(c, (db, actor) => addTimeOff(db, actor, input)), 201);
  });
  routes.post("/time-off/:id/archive", requirePermission("staff.read"), async (c) => {
    const id = idParam(c, "Time off");
    await record(c, (db, actor) => removeTimeOff(db, actor, id));
    return c.body(null, 204);
  });
  return routes;
}

import { Hono } from "hono";
import { draftNewEventProposal } from "../../records/sales/proposals";
import {
  leadAssignSchema,
  leadBulkAssignSchema,
  leadConvertSchema,
  leadManualSchema,
  leadMergeSchema,
  leadEventInputSchema,
  leadUpdateSchema,
  leadStatusChangeSchema,
} from "../../../shared/leads";
import { requireActor, requirePermission, type ResolveActor } from "../../auth";
import {
  historyRoute,
  idParam,
  pageRequest,
  parseBody,
  queryParam,
  recordRunner,
  sendPage,
  type AppContext,
  type AppEnv,
  type RunWithDb,
} from "../../hono";
import {
  assignLead,
  bulkAssignLeads,
  changeLeadStatus,
  createLeadEvent,
  convertLead,
  createManualLead,
  getLead,
  leadHistory,
  listLeads,
  listLeadEvents,
  listLeadBeos,
  listLeadOwners,
  updateLead,
} from "../../records/leads/leads";
import { leadDashboard } from "../../records/leads/lead-dashboard";
import {
  dismissLeadDuplicate,
  listLeadDuplicates,
  mergeLeadDuplicate,
} from "../../records/leads/lead-duplicates";

// Leads API (FLOW-100/111/112), mounted at /api/leads. Every route needs a signed-in
// user; leads the user can't see answer 404. POST / is manual entry (FLOW-101); every
// other source (collector, webhook, import) goes through createLead directly.
export function leadRoutes(options: {
  withDb?: RunWithDb;
  resolveActor?: ResolveActor;
}) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  routes.use("*", requireActor(options.resolveActor));
  const flag = (c: AppContext, key: string) => c.req.query(key) === "true";

  routes.get("/", requirePermission("leads.read"), async (c) =>
    sendPage(
      c,
      await record(c, (db, actor) =>
        listLeads(db, actor, {
          status: queryParam(c, "status"),
          source: queryParam(c, "source"),
          channel: queryParam(c, "channel"),
          assigned: queryParam(c, "assigned"),
          needsReview: flag(c, "needsReview"),
          triage: flag(c, "triage"),
          search: queryParam(c, "search"),
        }, pageRequest(c)),
      ),
    ),
  );
  routes.post("/", requirePermission("leads.create"), async (c) => {
    const input = await parseBody(c, leadManualSchema);
    return c.json(
      await record(c, (db, actor) => createManualLead(db, actor, input)),
      201,
    );
  });
  // Bulk assign from the triage queue. Admin only.
  routes.post("/assign", requirePermission("leads.assign"), async (c) => {
    const input = await parseBody(c, leadBulkAssignSchema);
    return c.json(
      await record(c, (db, actor) =>
        bulkAssignLeads(db, actor, input.leadIds, input.assignedSalespersonId),
      ),
    );
  });
  // Lead dashboard (FLOW-113): ?from=&to= are New York dates; the last 30 days by
  // default.
  routes.get("/dashboard", requirePermission("leads.read"), async (c) =>
    c.json(
      await record(c, (db, actor) =>
        leadDashboard(db, actor, {
          from: queryParam(c, "from"),
          to: queryParam(c, "to"),
        }),
      ),
    ),
  );
  routes.get("/owners", requirePermission("leads.read"), async (c) =>
    c.json(await record(c, (db) => listLeadOwners(db))),
  );
  // Possible duplicates (FLOW-110): the queue, merge into the kept lead, dismiss.
  routes.get("/duplicates", requirePermission("leads.read"), async (c) =>
    sendPage(
      c,
      await record(c, (db, actor) =>
        listLeadDuplicates(db, actor, pageRequest(c)),
      ),
    ),
  );
  routes.post(
    "/duplicates/:id/merge",
    requirePermission("leads.merge"),
    async (c) => {
      const id = idParam(c, "Duplicate");
      const input = await parseBody(c, leadMergeSchema);
      return c.json(
        await record(c, async (db, actor) =>
          getLead(
            db,
            actor,
            await mergeLeadDuplicate(db, actor, id, input.keepLeadId),
          ),
        ),
      );
    },
  );
  routes.post(
    "/duplicates/:id/dismiss",
    requirePermission("leads.merge"),
    async (c) => {
      const id = idParam(c, "Duplicate");
      await record(c, (db, actor) => dismissLeadDuplicate(db, actor, id));
      return c.body(null, 204);
    },
  );
  routes.get("/:id", requirePermission("leads.read"), async (c) => {
    const id = idParam(c, "Lead");
    return c.json(await record(c, (db, actor) => getLead(db, actor, id)));
  });
  routes.put("/:id", requirePermission("leads.update"), async (c) => {
    const id = idParam(c, "Lead");
    const input = await parseBody(c, leadUpdateSchema);
    return c.json(await record(c, (db, actor) => updateLead(db, actor, id, input)));
  });
  // Lead history (FLOW-185): read-only for anyone who can see the lead.
  historyRoute(routes, record, { path: "/:id", what: "Lead", guard: requirePermission("leads.read"), read: leadHistory });
  routes.post("/:id/assign", requirePermission("leads.assign"), async (c) => {
    const id = idParam(c, "Lead");
    const input = await parseBody(c, leadAssignSchema);
    return c.json(
      await record(c, (db, actor) =>
        assignLead(db, actor, id, input.assignedSalespersonId),
      ),
    );
  });
  routes.post("/:id/status", requirePermission("leads.update"), async (c) => {
    const id = idParam(c, "Lead");
    const input = await parseBody(c, leadStatusChangeSchema);
    return c.json(
      await record(c, (db, actor) => changeLeadStatus(db, actor, id, input)),
    );
  });
  routes.post("/:id/events", requirePermission("leads.update"), async (c) => {
    const id = idParam(c, "Lead");
    const input = await parseBody(c, leadEventInputSchema);
    return c.json(await record(c, (db, actor) => createLeadEvent(db, actor, id, input)), 201);
  });
  routes.get("/:id/events", requirePermission("leads.read"), async (c) => {
    const id = idParam(c, "Lead");
    return c.json(await record(c, (db, actor) => listLeadEvents(db, actor, id)));
  });
  routes.get("/:id/beos", requirePermission("leads.read"), async (c) => {
    const id = idParam(c, "Lead");
    return c.json(await record(c, (db, actor) => listLeadBeos(db, actor, id)));
  });
  routes.post("/:id/convert", requirePermission("leads.convert"), async (c) => {
    const id = idParam(c, "Lead");
    const input = await parseBody(c, leadConvertSchema);
    return c.json(
      await record(c, async (db, actor) => {
        const conversion = await convertLead(db, actor, id, input);
        // FLOW-376 AC1: the new event's proposal starts as a template draft.
        await draftNewEventProposal(db, actor, c.env ?? {}, conversion.event.id);
        return conversion;
      }),
    );
  });
  return routes;
}

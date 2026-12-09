import { Hono } from "hono";
import { emailAudienceSchema, emailTemplateInputSchema, emailUsedSchema } from "../../../shared/email-templates";
import { id as uuid } from "../../../shared/schema-primitives";
import { requireActor, requireAnyPermission, requirePermission, type ResolveActor } from "../../auth";
import { ApiError, idParam, parseBody, queryParam, recordRunner, type AppContext, type AppEnv, type RunWithDb } from "../../hono";
import {
  archiveEmailTemplate,
  createEmailTemplate,
  emailFillForEvent,
  listEmailTemplates,
  noteEmailDrafted,
  updateEmailTemplate,
} from "../../records/settings/email-templates";

// /api/email-templates (FLOW-807): Settings › Templates › Email templates, and
// drafting an email from an event or lead. Who may read and change each
// audience is checked in the record functions (Clients: email_templates.manage;
// Influencers: marketing.write).
export function emailTemplateRoutes(options: { withDb?: RunWithDb; resolveActor?: ResolveActor }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  routes.use("*", requireActor(options.resolveActor));
  const templateId = (c: AppContext) => idParam(c, "Email template");
  // The route guards are the outer rule; the record functions check the
  // template's own audience.
  const reader = requireAnyPermission("clients.read", "marketing.read");
  const manager = requireAnyPermission("email_templates.manage", "marketing.write");
  routes.get("/", reader, async (c) => {
    const given = queryParam(c, "audience");
    const audience = given === undefined ? undefined : emailAudienceSchema.safeParse(given);
    if (audience && !audience.success) throw new ApiError(400, "INVALID_REQUEST", "Unknown audience.");
    return c.json(await record(c, (db, actor) => listEmailTemplates(db, actor, audience?.data)));
  });
  routes.get("/fill", requirePermission("clients.read"), async (c) => {
    const eventId = uuid.safeParse(c.req.query("eventId"));
    if (!eventId.success) throw new ApiError(400, "INVALID_REQUEST", "Invalid event id.");
    return c.json(await record(c, (db, actor) => emailFillForEvent(db, actor, eventId.data)));
  });
  routes.post("/", manager, async (c) => {
    const input = await parseBody(c, emailTemplateInputSchema);
    return c.json(await record(c, (db, actor) => createEmailTemplate(db, actor, input)), 201);
  });
  routes.put("/:id", manager, async (c) => {
    const id = templateId(c);
    const input = await parseBody(c, emailTemplateInputSchema);
    return c.json(await record(c, (db, actor) => updateEmailTemplate(db, actor, id, input)));
  });
  routes.post("/:id/archive", manager, async (c) => {
    const id = templateId(c);
    await record(c, (db, actor) => archiveEmailTemplate(db, actor, id));
    return c.body(null, 204);
  });
  routes.post("/:id/used", requirePermission("clients.write"), async (c) => {
    const id = templateId(c);
    const { eventId } = await parseBody(c, emailUsedSchema);
    return c.json(await record(c, (db, actor) => noteEmailDrafted(db, actor, id, eventId)), 201);
  });
  return routes;
}

import { Hono } from "hono";
import { templateCreateSchema, templateDraftSchema } from "../../../shared/document-template";
import { requirePermission } from "../../auth";
import { idParam, parseBody, recordRunner, type AppContext, type AppEnv, type RunWithDb } from "../../hono";
import {
  createTemplate,
  getTemplate,
  listTemplates,
  publishTemplate,
  saveTemplateDraft,
  setDefaultTemplate,
} from "../../records/settings/document-templates";

// /api/document-templates (FLOW-515): Settings › Templates. Admin only
// (settings.manage), reads and writes; a structured proposal reads its template
// version through /api/proposals.
export function documentTemplateRoutes(options: { withDb?: RunWithDb }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  const guard = requirePermission("settings.manage");
  const templateId = (c: AppContext) => idParam(c, "Template");
  routes.get("/", guard, async (c) => c.json(await record(c, (db) => listTemplates(db))));
  routes.post("/", guard, async (c) => {
    const input = await parseBody(c, templateCreateSchema);
    return c.json(await record(c, (db, actor) => createTemplate(db, actor, input, c.env ?? {})), 201);
  });
  routes.get("/:id", guard, async (c) => c.json(await record(c, (db, actor) => getTemplate(db, actor, templateId(c), c.env ?? {}))));
  routes.put("/:id", guard, async (c) => {
    const id = templateId(c);
    const input = await parseBody(c, templateDraftSchema);
    return c.json(await record(c, (db, actor) => saveTemplateDraft(db, actor, id, input, c.env ?? {})));
  });
  routes.post("/:id/publish", guard, async (c) => {
    const id = templateId(c);
    return c.json(await record(c, (db, actor) => publishTemplate(db, actor, id, c.env ?? {})));
  });
  routes.post("/:id/default", guard, async (c) => {
    const id = templateId(c);
    return c.json(await record(c, (db, actor) => setDefaultTemplate(db, actor, id, c.env ?? {})));
  });
  return routes;
}

import { Hono } from "hono";
import { z } from "zod";
import { isBuiltinRole, roleKeySchema, roleSchema } from "../../../shared/access";
import { requirePermission } from "../../auth";
import { ApiError, parseBody, recordRunner, type AppEnv, type RunWithDb } from "../../hono";
import { createRole, readRoles, setRoleArchived, updateRole } from "../../records/settings/permissions";

// Stored roles (FLOW-393). Everyone signed in reads them, because every screen
// shows role names and the browser resolves a custom role's behavior; only
// users.manage (Admin) adds, changes, archives or restores one, audit-logged.
const label = z.string().trim().min(1, "A role needs a name.").max(60);
const createSchema = z.object({ key: roleKeySchema, label, basedOn: roleSchema });
const patchSchema = z
  .object({ label: label.optional(), basedOn: roleSchema.optional(), sortOrder: z.number().int().min(0).max(10_000).optional() })
  .strict();

function keyParam(key: string | undefined) {
  const parsed = roleKeySchema.safeParse(key);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "Role not found.");
  return parsed.data;
}

export function roleRoutes(options: { withDb?: RunWithDb }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  routes.get("/", requirePermission("auth.read"), async (c) => c.json(await record(c, (db) => readRoles(db))));
  routes.post("/", requirePermission("users.manage"), async (c) => {
    const input = await parseBody(c, createSchema);
    return c.json(await record(c, (db, actor) => createRole(db, actor, input)), 201);
  });
  routes.patch("/:key", requirePermission("users.manage"), async (c) => {
    const key = keyParam(c.req.param("key"));
    const patch = await parseBody(c, patchSchema);
    // Admin keeps its name's meaning: it can't be renamed away from Admin (AC4).
    if (key === "admin" && patch.label !== undefined && patch.label.trim().toLowerCase() !== "admin")
      throw new ApiError(400, "INVALID_ROLE", "Admin can't be renamed.");
    if (isBuiltinRole(key) && patch.basedOn !== undefined && patch.basedOn !== key)
      throw new ApiError(400, "INVALID_ROLE", "A built-in role's behavior can't be changed.");
    return c.json(await record(c, (db, actor) => updateRole(db, actor, key, patch)));
  });
  for (const [action, archived] of [["archive", true], ["restore", false]] as const)
    routes.post(`/:key/${action}`, requirePermission("users.manage"), async (c) => {
      const key = keyParam(c.req.param("key"));
      if (key === "admin") throw new ApiError(400, "INVALID_ROLE", "Admin can't be removed.");
      return c.json(await record(c, (db, actor) => setRoleArchived(db, actor, key, archived)));
    });
  return routes;
}

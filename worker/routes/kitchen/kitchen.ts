import { Hono } from "hono";
import { kitchenLineInputSchema } from "../../../shared/kitchen-overview";
import { requirePermission } from "../../auth";
import { idParam, parseBody, recordRunner, type AppEnv, type RunWithDb } from "../../hono";
import { getKitchenOverview, updateKitchenLine } from "../../records/kitchen/kitchen-overview";

// Kitchen › Overview (FLOW-293, FLOW-404), mounted at /api/kitchen. Reading
// follows event visibility; changing Who, Progress or Notes also needs kitchen
// menu edit rights (checked in records).
export function kitchenRoutes(options: { withDb?: RunWithDb }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  routes.get("/overview", requirePermission("events.read"), async (c) =>
    c.json(await record(c, (db, actor) => getKitchenOverview(db, actor))),
  );
  routes.patch("/lines/:id", requirePermission("events.read"), async (c) => {
    const menuLineId = idParam(c, "Menu line");
    const input = await parseBody(c, kitchenLineInputSchema);
    return c.json(await record(c, (db, actor) => updateKitchenLine(db, actor, menuLineId, input)));
  });
  return routes;
}

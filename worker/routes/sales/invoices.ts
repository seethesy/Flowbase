import { Hono } from "hono";
import { invoiceEditSchema } from "../../../shared/invoices";
import { requirePermission } from "../../auth";
import { historyRoute, idParam, queryParam, parseBody, recordRunner, type AppEnv, type RunWithDb } from "../../hono";
import { editInvoice, getInvoice, invoiceHistory, listInvoices } from "../../records/sales/invoices";
export function invoiceRoutes(options: { withDb?: RunWithDb }) {
  const routes = new Hono<AppEnv>();
  const record = recordRunner(options.withDb);
  routes.get("/", requirePermission("payments.record"), async (c) => c.json(await record(c, (db, actor) => listInvoices(db, actor, queryParam(c, "eventId")))));
  routes.get("/:id", requirePermission("payments.record"), async (c) => {
    const id = idParam(c, "Invoice");
    return c.json(await record(c, (db, actor) => getInvoice(db, actor, id)));
  });
  historyRoute(routes, record, { path: "/:id", what: "Invoice", guard: requirePermission("payments.record"), read: invoiceHistory });
  routes.put("/:id", requirePermission("payments.record"), async (c) => {
    const id = idParam(c, "Invoice");
    const input = await parseBody(c, invoiceEditSchema);
    return c.json(await record(c, (db, actor) => editInvoice(db, actor, id, input)));
  });
  return routes;
}

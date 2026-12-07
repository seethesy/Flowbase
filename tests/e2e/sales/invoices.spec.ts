import { test, expect, databaseTest, mockBrowserAuth } from "../auth-fixture";
import { browserDb, seedRecords } from "../database";
import { fallGala, juniper } from "../fixtures";
import { invoices } from "../../../worker/db/schema";
import { baseInvoiceContent } from "../../../shared/document-template";
import { startEditing, cancelEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";
import { seedUsers } from "../../../worker/db/seed";
const id = "e5400000-0000-4000-8000-000000000001";
async function seedInvoice() {
  await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), status: "finished" }] });
  await browserDb(async (db) => {
    await db.insert(invoices).values({ id, eventId: fallGala().id, number: "INV-1114", amountTotal: 100000, balanceDue: 100000, method: "zelle", documentId: id, content: { lines: [{ id: "food", section: "Catering quote", description: "Garden salad", amountCents: 100000 }], adjustments: [], paymentText: "Pay Example Catering" }, template: baseInvoiceContent(), company: { name: "Example Catering", address: "100 Example Way", logo: null }, eventTitle: "Fall gala", eventDate: "2026-11-14", clientName: "Juniper Example", recipient: "juniper@example.com" });
  });
}
test("pending invoices, disabled sending, full payment and review at 1280 with editor open", async ({ page }) => {
  await seedInvoice();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/sales/invoices");
  await expect(page.getByRole("row").filter({ hasText: "INV-1114" })).toContainText("$1,000.00");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await startEditing(page);
  await expectNoCrowding(page.locator(".invoice-filters"));
  await expectNoCrowding(page.locator(".invoice-actions").first());
  await cancelEditing(page);
  await page.getByRole("link", { name: "Review", exact: true }).click();
  // FLOW-610: no Review screen or "Save invoice"; the Line items card has its
  // own Edit, with Save at the card's foot.
  const lineItems = page.locator('[data-block-id="document"]');
  await expect(lineItems.getByRole("table", { name: "Line items" })).toContainText("Garden salad");
  await expect(page.getByRole("button", { name: "Save invoice", exact: true })).toHaveCount(0);
  await lineItems.getByRole("button", { name: "Edit", exact: true }).click();
  const description = lineItems.getByRole("textbox", { name: "Description", exact: true });
  await expect(description).toHaveValue("Garden salad");
  await startEditing(page);
  await expectNoCrowding(lineItems.getByRole("table", { name: "Line items" }).locator("tbody tr").first());
  await cancelEditing(page);
  await description.fill("Garden salad and soup");
  await lineItems.getByRole("button", { name: "Save", exact: true }).click();
  await expect(description).toHaveCount(0);
  await expect(lineItems.getByRole("table", { name: "Line items" })).toContainText("Garden salad and soup");
  await expect.poll(async () => (await browserDb((db) => db.select().from(invoices)))[0].content.lines[0].description).toBe("Garden salad and soup");
  await page.goto("/#/sales/invoices");
  await page.getByRole("button", { name: "Mark paid", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("1000.00");
  await expectNoCrowding(page.getByRole("dialog"));
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("row").filter({ hasText: "INV-1114" })).toContainText("Paid");
});
databaseTest("staff without Payments permission cannot see the tab or invoice screen", async ({ page }) => {
  const user = seedUsers.find((user) => user.role === "part_time_staff")!;
  await mockBrowserAuth(page, { userId: user.id });
  await page.goto("/#/sales/invoices");
  await expect(page.getByText("Payments permission is required.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Invoices", exact: true })).toHaveCount(0);
});
test("company invoice instructions fit with editor open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/settings?view=company");
  await startEditing(page);
  await expect(page.getByLabel("Zelle", { exact: true })).toBeVisible();
  await expectNoCrowding(page.locator(".invoice-payment-settings"));
});

test("opens the generated PDF from Documents and shows invoice status", async ({ page }) => {
  await seedInvoice();
  // Only object storage is substituted; render with the real shared renderer.
  const { registerInvoiceDocuments } = await import("../../../worker/records/sales/invoice-documents");
  const { JobRegistry } = await import("../../../worker/jobs/queue");
  const { jobs } = await import("../../../worker/db/schema");
  let pdf = Buffer.alloc(0);
  await browserDb(async (db) => {
    const [job] = await db.insert(jobs).values({ type: "invoice.render", payload: { id }, idempotencyKey: "invoice-preview-test" }).returning();
    const registry = new JobRegistry(); registerInvoiceDocuments(registry);
    await registry.get("invoice.render")!(job, { db, env: { FILES: { put: async (_key: string, data: ArrayBuffer) => { pdf = Buffer.from(data); } } } as never });
  });
  await page.route("**/invoice-storage.pdf", (route) => route.fulfill({ body: pdf, contentType: "application/pdf" }));
  await page.route(`**/api/documents/${id}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const url = new URL("/invoice-storage.pdf", route.request().url()).href;
    body.versions = body.versions.map((version: object) => ({ ...version, url, downloadUrl: url }));
    await route.fulfill({ response, json: body });
  });
  await page.goto("/#/documents");
  const row = page.getByRole("row").filter({ hasText: "INV-1114" });
  await expect(row).toContainText("Pending");
  await page.goto(`/#/documents/${id}`);
  await expect(page.getByLabel("Document PDF").locator("canvas").first()).toBeVisible();
});

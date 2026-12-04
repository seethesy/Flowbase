import { purgeRows } from "../../../worker/records/settings/purge";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../../worker/db/schema";
import { actorFor } from "../../../shared/access";
import { structuredDocumentSchema } from "../../../shared/structured-document";
import { defaultPublishedTemplate } from "../../../worker/records/settings/document-templates";
import { ensureEventInvoice, editInvoice, getInvoice, listInvoices } from "../../../worker/records/sales/invoices";
import { overrideEventStatus } from "../../../worker/records/events/events";
import { closeOutEvent } from "../../../worker/records/events/closeout";
import { recordPayment, archivePayment } from "../../../worker/records/sales/payments";
import { registerInvoiceDocuments } from "../../../worker/records/sales/invoice-documents";
import { JobRegistry } from "../../../worker/jobs/queue";
import type { Bindings } from "../../../worker/bindings";

const client = postgres(process.env.DATABASE_URL!, { max: 1 });
const db = drizzle(client, { schema });
const actor = actorFor("b5400000-0000-4000-8000-000000000001", "admin");
beforeAll(() => migrate(db, { migrationsFolder: "drizzle" }));
beforeEach(async () => {
  await db.execute(sql`truncate events, users, document_templates, settings, jobs, attachments cascade`);
  await db.insert(schema.users).values({ id: actor.userId, email: "invoice-admin@example.com", name: "Invoice Admin", role: "admin", mobile: "2025550100", status: "active" });
});
afterAll(async () => { await db.execute(sql`truncate events, users, document_templates, settings, jobs, attachments cascade`); await client.end(); });
async function event(structured = true) {
  const [row] = await db.insert(schema.events).values({ title: "Example gala", startsAt: new Date("2026-12-31T18:00:00Z"), status: "preparation", contactName: "Alex Example", contactEmail: "alex@example.com", paymentMethod: "zelle", guestCount: 10 }).returning();
  const [proposal] = await db.insert(schema.proposals).values({ eventId: row.id, title: "Example quote", active: true }).returning();
  const template = await defaultPublishedTemplate(db, "proposal");
  const document = structured ? structuredDocumentSchema.parse({ templateId: template.templateId, templateVersionId: template.id, templateVersion: template.number, values: { guestCount: "10" }, catering: { perGuestCents: 10000, menuItems: [{ id: "menu", name: "Garden salad" }] }, adjustments: [{ id: "fee", label: "Service charge", type: "fee", mode: "percent", amount: 10, appliesTo: "all" }] }) : null;
  const [version] = await db.insert(schema.proposalVersions).values({ proposalId: proposal.id, number: 1, status: "ready", completedAt: new Date(), docx: { key: "synthetic.docx", fileName: "synthetic.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 10 }, document }).returning();
  await db.update(schema.proposals).set({ currentVersionId: version.id }).where(eq(schema.proposals.id, proposal.id));
  return row;
}
it("creates from closeout with proposal totals and deposit, and queues a PDF", async () => {
  const row = await event();
  await recordPayment(db, actor, row.id, { amountCents: 50000, method: "zelle", receivedOn: "2026-12-01", reference: "", note: "" });
  await closeOutEvent(db, actor, row.id, { lines: [], notes: "", subRentals: [] });
  const [invoice] = await listInvoices(db, actor);
  expect(invoice).toMatchObject({ status: "pending", amountTotal: 110000, paidToDate: 50000, balanceDue: 60000, number: "INV-1231", needsLines: false });
  expect(invoice.content.lines[0].description).toContain("Garden salad");
  const registry = new JobRegistry(); registerInvoiceDocuments(registry);
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.type, "invoice.render"));
  const stored: ArrayBuffer[] = [];
  await registry.get("invoice.render")!(job, { db, env: { FILES: { put: async (_key: string, bytes: ArrayBuffer) => { stored.push(bytes); } } } as unknown as Bindings });
  expect(new TextDecoder().decode(stored[0].slice(0, 5))).toBe("%PDF-");
  expect((await db.select().from(schema.attachments).where(eq(schema.attachments.id, invoice.documentId)))[0].docType).toBe("invoice");
});
it("manual finish and re-finish create only one; dates collide with numbered suffixes; imported Word needs lines", async () => {
  const first = await event(); const second = await event(false);
  await overrideEventStatus(db, actor, first.id, { status: "finished", reason: "Complete" });
  await overrideEventStatus(db, actor, first.id, { status: "preparation", reason: "Reopen" });
  await overrideEventStatus(db, actor, first.id, { status: "finished", reason: "Complete" });
  await overrideEventStatus(db, actor, second.id, { status: "finished", reason: "Complete" });
  const rows = await listInvoices(db, actor);
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => row.number).sort()).toEqual(["INV-1231", "INV-1231-2"]);
  expect(rows.find((row) => row.eventId === second.id)).toMatchObject({ needsLines: true, status: "pending", amountTotal: 0 });
});
it("partial/full payments and reversals update invoice status; pending edits queue fresh PDFs", async () => {
  const row = await event();
  const invoice = await db.transaction((tx) => ensureEventInvoice(tx, actor, row.id));
  const original = await getInvoice(db, actor, invoice.id);
  const edited = await editInvoice(db, actor, invoice.id, { content: { ...original.content, paymentText: "Pay to Example Catering" }, updatedAt: original.updatedAt });
  expect(edited.content.paymentText).toBe("Pay to Example Catering");
  await expect(editInvoice(db, actor, invoice.id, { content: original.content, updatedAt: original.updatedAt })).rejects.toMatchObject({ status: 409 });
  await recordPayment(db, actor, row.id, { amountCents: 50000, method: "check", receivedOn: "2026-12-31", reference: "", note: "" });
  expect(await getInvoice(db, actor, invoice.id)).toMatchObject({ status: "pending", balanceDue: 60000 });
  await recordPayment(db, actor, row.id, { amountCents: 60000, method: "check", receivedOn: "2026-12-31", reference: "", note: "" });
  const paid = await getInvoice(db, actor, invoice.id);
  expect(paid).toMatchObject({ status: "paid", balanceDue: 0 });
  await expect(editInvoice(db, actor, invoice.id, { content: paid.content, updatedAt: paid.updatedAt })).rejects.toMatchObject({ status: 409 });
  const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.eventId, row.id));
  await archivePayment(db, actor, row.id, payment.id);
  expect(await getInvoice(db, actor, invoice.id)).toMatchObject({ status: "pending", balanceDue: payment.amountCents });
  await expect(listInvoices(db, actorFor(actor.userId, "part_time_staff"))).rejects.toMatchObject({ status: 403 });
});

it("permanently deleting an event also removes its invoice", async () => {
  const row = await event();
  await db.transaction((tx) => ensureEventInvoice(tx, actor, row.id));
  await db.transaction((tx) => purgeRows(tx, "events", row.id));
  expect(await db.select().from(schema.invoices)).toEqual([]);
});

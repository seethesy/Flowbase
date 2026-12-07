import { describe, expect, it } from "vitest";
import { invoiceBalance, invoiceEditSchema, invoiceNumber, invoiceSchema, invoiceTotal } from "../../shared/invoices";
import { baseInvoiceContent, templateContentSchema } from "../../shared/document-template";
import { companyProfileSchema } from "../../shared/settings";
import { buildInvoiceModel, invoiceFigures, withInvoicePart } from "../../src/features/sales/invoices/invoice-model";
import { plainText } from "../../src/features/documents/export/doc-model";
import { renderPdf } from "../../src/features/documents/render/pdf";

const id = "b5400000-0000-4000-8000-000000000001";
const content = { lines: [{ id: "catering", section: "Catering quote", description: "Garden salad\nRoasted vegetables", amountCents: 100000 }], adjustments: [{ label: "Service charge", amountCents: 10000 }, { label: "Tax", amountCents: 6000 }], paymentText: "Zelle instructions" };
const invoice = () => invoiceSchema.parse({ id, eventId: id, documentId: id, number: "INV-1231", status: "pending", eventTitle: "Example gala", eventDate: "2026-12-31", clientName: "Alex Example", recipient: "alex@example.com", amountTotal: 116000, balanceDue: 66000, paidToDate: 50000, method: "zelle", sentAt: null, paidAt: null, createdAt: "2026-12-31T12:00:00Z", updatedAt: "2026-12-31T12:00:00Z", needsLines: false, content, template: baseInvoiceContent(), company: { name: "Example Catering", address: "100 Example Way", logo: null } });
describe("invoice totals and output", () => {
  it("numbers by event date with collision suffixes", () => {
    expect(invoiceNumber("2026-12-31")).toBe("INV-1231");
    expect(invoiceNumber("2027-12-31", 3)).toBe("INV-1231-3");
  });
  it("calculates deposit, partial, full and excess payments without negative balances", () => {
    expect(invoiceTotal(content)).toBe(116000);
    expect(invoiceBalance(invoiceTotal(content), 50000)).toBe(66000);
    expect(invoiceBalance(116000, 116000)).toBe(0);
    expect(invoiceBalance(116000, 120000)).toBe(0);
  });
  it("validates line amounts and the aggregate storage limit", () => {
    expect(invoiceEditSchema.safeParse({ content: { ...content, lines: [...content.lines, ...content.lines] }, updatedAt: invoice().updatedAt }).success).toBe(false);
    expect(invoiceEditSchema.safeParse({ content: { ...content, lines: [{ ...content.lines[0], amountCents: -1 }] }, updatedAt: invoice().updatedAt }).success).toBe(false);
    expect(invoiceEditSchema.safeParse({ content: { ...content, lines: [{ ...content.lines[0], amountCents: 2_000_000_000 }] }, updatedAt: invoice().updatedAt }).success).toBe(false);
  });
  it.each(["zelle", "check"] as const)("prints configured %s instructions, grouped lines, fees and deposit", (method) => {
    const company = companyProfileSchema.parse({ name: "Example Catering", invoicePaymentText: { [method]: `${method} payment details` } });
    const sample = invoice();
    const model = buildInvoiceModel({ ...sample, method, content: { ...sample.content, paymentText: company.invoicePaymentText[method] } });
    const output = plainText([...model.header, ...model.body]);
    for (const text of ["Example Catering", "100 Example Way", "INVOICE", "INV-1231", "Alex Example", "Garden salad", "Service charge", "Tax", "$1,160.00", "Paid to date", "$500.00", "Balance due", "$660.00", `${method} payment details`]) expect(output).toContain(text);
    expect(model.body.at(-1)).toMatchObject({ align: "right" });
  });
  it("uses the document renderer to produce a PDF and handles quotes in client names", async () => {
    const sample = invoice();
    sample.clientName = 'Alex "Example" \\ Catering';
    sample.template = templateContentSchema.parse({ ...sample.template, blocks: [...sample.template.blocks, { id: "thanks", kind: "locked", content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Thank you {clientName}" }] }] } }] });
    const model = buildInvoiceModel(sample);
    expect(plainText(model.body)).toContain(sample.clientName);
    const { bytes } = await renderPdf(model, async () => { throw new Error("Standard font needs no network"); }, sample.number);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});

// FLOW-610: the Invoice page's Line items and Fees cards each save only their
// part; Subtotal, Total and Balance due follow the edit.
describe("Invoice page totals after card edits", () => {
  it("adds a line: Subtotal, Total and Balance due go up by its amount", () => {
    const draft = { ...content, lines: [...content.lines, { id: "bar", section: "Bar", description: "Full bar, 5 hours", amountCents: 29400 }] };
    expect(invoiceFigures(content, 50000)).toEqual({ subtotal: 100000, total: 116000, balanceDue: 66000 });
    expect(invoiceFigures(withInvoicePart(content, "lines", draft), 50000)).toEqual({ subtotal: 129400, total: 145400, balanceDue: 95400 });
  });
  it("edits fees: Subtotal stays, Total and Balance due follow, and a discount lowers them", () => {
    const draft = { ...content, adjustments: [...content.adjustments, { label: "Discount", amountCents: -20000 }] };
    expect(invoiceFigures(withInvoicePart(content, "adjustments", draft), 50000)).toEqual({ subtotal: 100000, total: 96000, balanceDue: 46000 });
  });
  it("saves only the edited card's part, and never shows a negative balance", () => {
    const draft = { lines: [], adjustments: [], paymentText: "Changed" };
    expect(withInvoicePart(content, "paymentText", draft)).toEqual({ ...content, paymentText: "Changed" });
    expect(withInvoicePart(content, "lines", draft).adjustments).toEqual(content.adjustments);
    expect(invoiceFigures(content, 200000).balanceDue).toBe(0);
  });
});

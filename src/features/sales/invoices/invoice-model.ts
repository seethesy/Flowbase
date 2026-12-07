import { invoiceBalance, invoiceTotal, type Invoice, type InvoiceContent } from "../../../../shared/invoices";
import { fieldLabels, fillTokens, pricedSectionLabels, type RichNode } from "../../../../shared/document-template";
import { formatCents } from "../../../../shared/payments";
import { paragraph, table, text, type DocModel } from "../../documents/export/doc-model";
import { imageFromSrc, tiptapToModel } from "../proposal-editor/tiptap-doc";

// FLOW-540: the preview and stored PDF share FLOW-516's model/layout/renderer.
export function buildInvoiceModel(invoice: Invoice): DocModel {
  const { content, template, company } = invoice;
  const values = { clientName: invoice.clientName, eventTitle: invoice.eventTitle, date: invoice.eventDate, email: invoice.recipient };
  const style = template.style;
  const model: DocModel = {
    header: [paragraph(company.name), ...company.address.split("\n").map((line) => paragraph(line))], footer: [], body: [],
    page: { margins: { top: style.margins.top * 72, bottom: style.margins.bottom * 72, left: style.margins.side * 72, right: style.margins.side * 72 }, font: style.bodyFont, headingFont: style.headingFont, fontSize: 10, color: style.accent.replace("#", ""), pageNumbers: true },
  };
  const logo = company.logo ? imageFromSrc(company.logo, 200, 80, company.name) : null;
  if (logo) model.header.unshift(paragraph([logo]));
  model.body.push(paragraph(`${invoice.number} · Invoice date: ${invoice.createdAt.slice(0, 10)}`, { align: "right" }));
  const printed = new Set<string>();
  const lines = (section?: string) => {
    for (const line of content.lines.filter((line) => !printed.has(line.id) && (!section || line.section.toLowerCase() === section.toLowerCase()))) {
      printed.add(line.id);
      model.body.push(table([[line.section, formatCents(line.amountCents)]], { borders: false }));
      for (const description of line.description.split("\n")) model.body.push(paragraph(description, { list: { type: "bullet", level: 1 } }));
    }
  };
  for (const block of template.blocks) {
    switch (block.kind) {
      case "locked": {
        const fill = (node: RichNode): RichNode => ({ ...node, ...(node.text !== undefined && { text: fillTokens(node.text, values) }), ...(node.content && { content: node.content.map(fill) }) });
        const doc = fill(block.content);
        const blocks = tiptapToModel(doc);
        if (block.repeat) model.header.push(...blocks.filter((one) => one.kind === "paragraph"));
        else model.body.push(...blocks);
        break;
      }
      case "fields":
        for (const field of block.fields) {
          const value = values[field as keyof typeof values];
          if (value) model.body.push(paragraph(`${field === "clientName" ? "Bill to" : field === "date" ? "Event date" : fieldLabels[field]}: ${value}`));
        }
        break;
      case "priced": lines(pricedSectionLabels[block.section]); break;
      case "custom": lines(); break;
      case "breakdown":
        lines();
        model.body.push(table([
          ["Subtotal", formatCents(content.lines.reduce((sum, line) => sum + line.amountCents, 0))],
          ...content.adjustments.map((line) => [line.label, formatCents(line.amountCents)]),
          ["Total", formatCents(invoice.amountTotal)],
          ...(invoice.paidToDate ? [["Paid to date", formatCents(invoice.paidToDate)], ["Balance due", formatCents(invoice.balanceDue)]] : []),
        ], { borders: false }));
        break;
      case "page_break": model.body.push({ kind: "pageBreak" }); break;
    }
  }
  if (invoice.needsLines) model.body.push(paragraph("Needs lines"));
  for (const line of content.paymentText.split("\n")) model.body.push(paragraph([text(line)], { align: "right", spaceBefore: 6 }));
  return model;
}

// FLOW-610: the Invoice page edits one card's part of the content at a time.
export type InvoicePart = "lines" | "adjustments" | "paymentText";
export const withInvoicePart = (content: InvoiceContent, part: InvoicePart, draft: InvoiceContent): InvoiceContent =>
  ({ ...content, [part]: draft[part] });
// Subtotal (the lines), Total (with fees, discounts and taxes) and Balance due
// (after what was paid), as the page's cards and At a glance show them.
export function invoiceFigures(content: InvoiceContent, paidToDate: number) {
  const subtotal = content.lines.reduce((sum, line) => sum + line.amountCents, 0);
  const total = invoiceTotal(content);
  return { subtotal, total, balanceDue: invoiceBalance(total, paidToDate) };
}

import { eq } from "drizzle-orm";
import { attachments, invoices } from "../../db/schema";
import type { JobRegistry } from "../../jobs/queue";
import { buildInvoiceModel } from "../../../src/features/sales/invoices/invoice-model";
import { renderPdf } from "../../../src/features/documents/render/pdf";
import { invoiceStatement, presentInvoice, receivedForInvoice } from "./invoices";

export function registerInvoiceDocuments(registry: JobRegistry) {
  registry.register("invoice.render", async (job, { db, env }) => {
    if (!env?.FILES?.put) throw new Error("File storage is required to render invoice PDFs.");
    const id = String((job.payload as { id: string }).id);
    await db.transaction(async (tx) => {
      // Serialize render jobs and edits: an older PDF cannot replace a newer one.
      const [row] = await tx.select().from(invoices).where(eq(invoices.id, id)).for("update");
      if (!row) return;
      const model = buildInvoiceModel(presentInvoice(row, await receivedForInvoice(tx, row.eventId)), await invoiceStatement(tx, row.eventId));
      const { bytes } = await renderPdf(model, async (_family, style) => {
        const fonts = {
          regular: () => import("@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff"),
          italic: () => import("@fontsource/playfair-display/files/playfair-display-latin-400-italic.woff"),
          bold: () => import("@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff"),
          boldItalic: () => import("@fontsource/playfair-display/files/playfair-display-latin-700-italic.woff"),
        };
        return new Uint8Array((await fonts[style]()).default);
      }, row.number);
      const key = `invoices/${id}/invoice.pdf`;
      await env.FILES!.put!(key, Uint8Array.from(bytes).buffer, { httpMetadata: { contentType: "application/pdf" } });
      await tx.insert(attachments).values({
        id: row.documentId, documentId: row.documentId, recordType: "event", recordId: row.eventId,
        group: "invoice", fileName: `${row.number}.pdf`, displayName: row.number, docType: "invoice",
        versionNumber: 1, protected: true, status: "ready",
        variants: [{ name: "original", key, contentType: "application/pdf", size: bytes.length }],
      }).onConflictDoUpdate({ target: attachments.id, set: {
        variants: [{ name: "original", key, contentType: "application/pdf", size: bytes.length }], updatedAt: new Date(),
      } });
    });
  });
}

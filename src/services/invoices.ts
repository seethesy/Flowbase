import { invoiceSchema, type InvoiceContent } from "../../shared/invoices";
import { at, request } from "./core";
export const invoicesApi = {
  list: (eventId?: string) => request(invoiceSchema.array(), `/api/invoices${eventId ? `?eventId=${encodeURIComponent(eventId)}` : ""}`),
  get: (id: string) => request(invoiceSchema, at("invoices", id)),
  save: (id: string, content: InvoiceContent, updatedAt: string) => request(invoiceSchema, at("invoices", id), "PUT", { content, updatedAt }),
};

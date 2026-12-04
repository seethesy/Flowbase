import { z } from "zod";
import { id, localDate } from "./schema-primitives";
import { paymentMethodSchema } from "./payments";
import { templateContentSchema } from "./document-template";

export const invoiceStatuses = ["pending", "sent", "paid"] as const;
const money = z.number().int().min(0).max(2_000_000_000);
export const invoiceContentSchema = z.object({
  lines: z.array(z.object({ id: z.string().min(1), section: z.string().max(100), description: z.string().min(1).max(2000), amountCents: money })).max(500),
  adjustments: z.array(z.object({ label: z.string().min(1).max(100), amountCents: z.number().int().min(-2_000_000_000).max(2_000_000_000) })).max(30),
  paymentText: z.string().max(4000),
}).refine((content) => new Set(content.lines.map((line) => line.id)).size === content.lines.length, "Each invoice line needs a unique id.");
export type InvoiceContent = z.infer<typeof invoiceContentSchema>;
export const invoiceTotal = (content: InvoiceContent) => Math.max(0, content.lines.reduce((sum, line) => sum + line.amountCents, 0) + content.adjustments.reduce((sum, line) => sum + line.amountCents, 0));
export const invoiceBalance = (total: number, received: number) => Math.max(0, total - received);
export const invoiceNumber = (date: string, suffix = 1) => `INV-${date.slice(5, 7)}${date.slice(8, 10)}${suffix === 1 ? "" : `-${suffix}`}`;
export const invoiceSchema = z.object({
  id, eventId: id, number: z.string(), status: z.enum(invoiceStatuses),
  eventTitle: z.string(), eventDate: localDate, clientName: z.string(), recipient: z.string(),
  amountTotal: money, balanceDue: money, paidToDate: money, method: paymentMethodSchema.nullable(),
  sentAt: z.string().nullable(), paidAt: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
  needsLines: z.boolean(), documentId: id, content: invoiceContentSchema, template: templateContentSchema,
  company: z.object({ name: z.string(), address: z.string(), logo: z.string().nullable() }),
});
export type Invoice = z.infer<typeof invoiceSchema>;
export const invoiceEditSchema = z.object({ content: invoiceContentSchema, updatedAt: z.string().datetime({ offset: true }) }).strict()
  .refine(({ content }) => invoiceTotal(content) <= 2_000_000_000, "The invoice total is too large.");

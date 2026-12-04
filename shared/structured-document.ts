import { z } from "zod";
import { adjustmentSchema, publishedTemplateSchema, richDocSchema, type PricedSection } from "./document-template";
import { id } from "./schema-primitives";

// FLOW-517: a proposal (or BEO) version made in the structured editor stores
// its document as JSON on the version (proposal_versions.document): the
// template version it was made from, and per block what was filled in. The
// event's own details are not copied here except as the values at save time
// (`values`), so a sent version re-renders exactly as sent (FLOW-516).
// Priced sections, Drinks and The Team are filled by their own tickets
// (FLOW-518/519/520); their parts default to empty.

const text = (max: number) => z.string().max(max).default("");
const lineId = z.string().trim().min(1).max(100);
const cents = z.number().int().min(-100_000_000_00).max(100_000_000_00);

export const scheduleRowSchema = z.object({ id: lineId, time: text(60), description: text(500) });
export type ScheduleRow = z.infer<typeof scheduleRowSchema>;

export const customLineSchema = z.object({
  id: lineId,
  name: z.string().trim().min(1, "Every priced line needs a name.").max(200),
  amountCents: cents,
});
export const customSectionSchema = z.object({
  id: lineId,
  title: z.string().trim().min(1, "Every custom section needs a title.").max(200),
  content: richDocSchema,
  lines: z.array(customLineSchema).max(50).default([]),
});
export type CustomSection = z.infer<typeof customSectionSchema>;

export const documentPhotoSchema = z.object({
  id: lineId,
  // The Photo document on the event (shared/photos.ts).
  attachmentId: id,
  caption: text(300),
});
export type DocumentPhoto = z.infer<typeof documentPhotoSchema>;

// Catering quote (FLOW-518): the per-guest line, menu items (no prices) and
// custom items with a price and optional details.
export const cateringSchema = z.object({
  perGuestCents: cents.nullable().default(null),
  menuItems: z.array(z.object({ id: lineId, name: z.string().max(200), group: text(100) })).max(300).default([]),
  customItems: z.array(z.object({ id: lineId, name: z.string().max(200), priceCents: cents, details: text(1000) })).max(100).default([]),
});
// Drinks (FLOW-519): packages, each non-alcoholic or alcohol.
export const drinkPackageLineSchema = z.object({
  id: lineId,
  name: z.string().max(200),
  alcoholic: z.boolean().default(false),
  lines: z.array(z.string().max(200)).max(100).default([]),
  priceCents: cents,
});
export const staffingLineSchema = z.object({
  id: lineId,
  position: z.string().max(200),
  hourlyRateCents: cents,
  hours: z.number().nonnegative().max(1000),
  count: z.number().int().nonnegative().max(1000),
});
export const rentalLineSchema = z.object({
  id: lineId,
  item: z.string().max(200),
  details: text(500),
  category: text(100),
  unitPriceCents: cents,
  quantity: z.number().nonnegative().max(1_000_000),
});
export const feeLineSchema = z.object({ id: lineId, name: z.string().max(200), amountCents: cents });
export const teamMemberSchema = z.object({ id: lineId, name: z.string().max(200), title: text(200), bio: text(4000) });
export type TeamMember = z.infer<typeof teamMemberSchema>;

export const structuredDocumentSchema = z.object({
  documentType: z.enum(["proposal", "beo"]).default("proposal"),
  templateId: id,
  templateVersionId: id,
  templateVersion: z.number().int().positive(),
  // The event's values when this version was saved (for re-rendering).
  values: z.record(z.string(), z.string().max(2000)).default({}),
  schedule: z.array(scheduleRowSchema).max(50).default([]),
  customSections: z.array(customSectionSchema).max(30).default([]),
  photos: z.array(documentPhotoSchema).max(60).default([]),
  team: z.array(teamMemberSchema).max(30).default([]),
  catering: cateringSchema.default({ perGuestCents: null, menuItems: [], customItems: [] }),
  drinks: z.array(drinkPackageLineSchema).max(50).default([]),
  staffing: z.array(staffingLineSchema).max(100).default([]),
  rentals: z.array(rentalLineSchema).max(300).default([]),
  fees: z.array(feeLineSchema).max(50).default([]),
  // The breakdown's fees, discounts and taxes as edited for this proposal;
  // null: the template's defaults.
  adjustments: z.array(adjustmentSchema).max(20).nullable().default(null),
});
export type StructuredDocument = z.infer<typeof structuredDocumentSchema>;
export type StructuredDocumentInput = z.input<typeof structuredDocumentSchema>;

// --- Totals (the estimated breakdown) --------------------------------------------

export function sectionTotals(doc: Pick<StructuredDocument, "catering" | "drinks" | "staffing" | "rentals" | "fees">, guestCount: number | null) {
  const catering = (doc.catering.perGuestCents ?? 0) * (guestCount ?? 0)
    + doc.catering.customItems.reduce((sum, item) => sum + item.priceCents, 0);
  const totals: Record<PricedSection, number> = {
    catering_quote: catering,
    drinks: doc.drinks.reduce((sum, pack) => sum + pack.priceCents, 0),
    staffing: doc.staffing.reduce((sum, line) => sum + Math.round(line.hourlyRateCents * line.hours * line.count), 0),
    rentals: doc.rentals.reduce((sum, line) => sum + Math.round(line.unitPriceCents * line.quantity), 0),
    fees: doc.fees.reduce((sum, line) => sum + line.amountCents, 0),
  };
  return totals;
}

export type BreakdownRow = { label: string; cents: number; kind: "section" | "custom" | "fee" | "discount" | "tax" | "total" };

// Category rows (one per section with a total, then each custom section's
// priced lines as its own row), then fees, discounts (negative) and taxes,
// each worked out on the sections it applies to, then the Total Cost.
export function breakdownRows(
  doc: StructuredDocument,
  adjustments: z.infer<typeof adjustmentSchema>[],
  sectionLabels: Record<PricedSection, string>,
  guestCount: number | null,
): BreakdownRow[] {
  const totals = sectionTotals(doc, guestCount);
  const rows: BreakdownRow[] = [];
  for (const [section, cents] of Object.entries(totals) as [PricedSection, number][])
    if (cents) rows.push({ label: sectionLabels[section], cents, kind: "section" });
  for (const custom of doc.customSections) {
    const cents = custom.lines.reduce((sum, line) => sum + line.amountCents, 0);
    if (custom.lines.length) rows.push({ label: custom.title, cents, kind: "custom" });
  }
  const customCents = rows.filter((row) => row.kind === "custom").reduce((sum, row) => sum + row.cents, 0);
  const base = (applies: "all" | PricedSection[]) =>
    applies === "all"
      ? Object.values(totals).reduce((sum, cents) => sum + cents, 0) + customCents
      : applies.reduce((sum, section) => sum + totals[section], 0);
  const order = { fee: 0, discount: 1, tax: 2 } as const;
  for (const adjustment of [...adjustments].sort((a, b) => order[a.type] - order[b.type])) {
    const amount = adjustment.mode === "percent" ? Math.round((base(adjustment.appliesTo) * adjustment.amount) / 100) : Math.round(adjustment.amount);
    if (!amount) continue;
    rows.push({ label: adjustment.label, cents: adjustment.type === "discount" ? -amount : amount, kind: adjustment.type });
  }
  rows.push({ label: "Total Cost", cents: rows.reduce((sum, row) => sum + row.cents, 0), kind: "total" });
  return rows;
}

// GET /api/proposals/:id/structured and POST …/structured/new (FLOW-517): what
// the editor and the renderer need: the template version, the document, the
// event's values now and the salesperson for the page header.
export const structuredContextSchema = z.object({
  proposalId: id,
  proposalTitle: z.string(),
  eventId: id,
  eventTitle: z.string(),
  // Null for a fresh document not saved yet (New from template).
  versionId: id.nullable(),
  versionNumber: z.number().int().nullable(),
  template: publishedTemplateSchema,
  document: structuredDocumentSchema,
  values: z.record(z.string(), z.string()),
  guestCount: z.number().int().nullable(),
  salesperson: z.object({ name: z.string(), title: z.string(), email: z.string(), phone: z.string() }).nullable(),
  // Short-lived links by attachment id: the template's logo and watermark and
  // the document's photos.
  pictures: z.record(z.string(), z.string()).default({}),
});
export type StructuredContext = z.infer<typeof structuredContextSchema>;

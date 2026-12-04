import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import {
  structuredDocumentSchema,
  type RentalLine,
  type StructuredCatalog,
  type StructuredContext,
  type StructuredDocument,
  type structuredRentalsInputSchema,
} from "../../../shared/structured-document";
import type { z } from "zod";
import type { PublishedTemplate } from "../../../shared/document-template";
import { pictureUrls } from "../../attachments/records";
import type { Bindings } from "../../bindings";
import type { Db } from "../../db/client";
import { events, inventoryRentalDetails, masterInventoryItems, proposalVersions, recipes, users } from "../../db/schema";
import { ApiError } from "../../hono";
import { defaultPublishedTemplate, publishedTemplateVersion } from "../settings/document-templates";
import { draftValuesFor } from "./proposal-drafts";
import { linkedInventoryLines, previewAssociatedRentals, rentalItems } from "../events/linked-inventory";
import { findVisibleProposal, mayUpload, uploadRefusal } from "./proposals";

// FLOW-517: the structured editor's data. A proposal whose current version was
// made in the structured editor opens with that version's document and its
// template version; New from template starts a fresh document from the default
// proposal template (nothing is stored until Save as new version, which uploads
// the document with the files the renderer made, FLOW-516).

async function context(db: Db, actor: Actor, id: string) {
  const proposal = await findVisibleProposal(db, actor, id);
  const [event] = await db
    .select({ title: events.title, guestCount: events.guestCount, salespersonId: events.assignedSalespersonId })
    .from(events).where(eq(events.id, proposal.eventId));
  const values = (await draftValuesFor(db, [proposal.eventId])).get(proposal.eventId) ?? {};
  const [person] = event?.salespersonId
    ? await db.select({ name: users.name, email: users.email, phone: users.mobile, title: users.proposalTitle }).from(users).where(eq(users.id, event.salespersonId))
    : [];
  return {
    proposal,
    base: {
      proposalId: proposal.id,
      proposalTitle: proposal.title,
      eventId: proposal.eventId,
      eventTitle: event?.title ?? proposal.title,
      values: values as Record<string, string>,
      guestCount: event?.guestCount ?? null,
      // FLOW-513: the salesperson's proposal title from their staff profile.
      salesperson: person ? { name: person.name, title: person.title, email: person.email, phone: person.phone } : null,
    },
  };
}

const pictures = (db: Db, env: Partial<Bindings>, template: PublishedTemplate, document: StructuredDocument) =>
  pictureUrls(db, env, [
    ...[template.content.style.logo, template.content.style.watermark].flatMap((one) => (one ? [one.attachmentId] : [])),
    ...document.photos.map((photo) => photo.attachmentId),
  ]);

export async function getStructuredProposal(db: Db, actor: Actor, env: Partial<Bindings>, id: string): Promise<StructuredContext> {
  const { proposal, base } = await context(db, actor, id);
  const [version] = proposal.currentVersionId
    ? await db.select({ id: proposalVersions.id, number: proposalVersions.number, document: proposalVersions.document })
      .from(proposalVersions).where(eq(proposalVersions.id, proposal.currentVersionId))
    : [];
  if (!version?.document)
    throw new ApiError(409, "NOT_STRUCTURED", "This proposal's current version wasn't made from a template. Use New from template to start one.");
  const document = structuredDocumentSchema.parse(version.document);
  const template = await publishedTemplateVersion(db, document.templateVersionId);
  return { ...base, versionId: version.id, versionNumber: version.number, template, document, pictures: await pictures(db, env, template, document) };
}

export async function newStructuredProposal(db: Db, actor: Actor, env: Partial<Bindings>, id: string): Promise<StructuredContext> {
  const { proposal, base } = await context(db, actor, id);
  // AC8: whoever may upload a version at this stage.
  if (!mayUpload(proposal.stage)) throw uploadRefusal(proposal.stage);
  const template = await defaultPublishedTemplate(db, "proposal");
  const breakdown = template.content.blocks.find((block) => block.kind === "breakdown");
  const document: StructuredDocument = structuredDocumentSchema.parse({
    documentType: "proposal",
    templateId: template.templateId,
    templateVersionId: template.id,
    templateVersion: template.number,
    values: base.values,
    adjustments: breakdown?.kind === "breakdown" ? breakdown.adjustments : null,
    // FLOW-518: the price per guest from the proposal's last structured
    // version; Rentals from the event's linked inventory items.
    catering: { perGuestCents: await lastPerGuest(db, id), menuItems: [], customItems: [] },
    rentals: await rentalsFromLinked(db, actor, proposal.eventId),
  });
  return { ...base, versionId: null, versionNumber: null, template, document, pictures: await pictures(db, env, template, document) };
}

async function lastPerGuest(db: Db, proposalId: string): Promise<number | null> {
  const [last] = await db.select({ document: proposalVersions.document }).from(proposalVersions)
    .where(and(eq(proposalVersions.proposalId, proposalId), eq(proposalVersions.status, "ready"), isNotNull(proposalVersions.document)))
    .orderBy(desc(proposalVersions.number)).limit(1);
  return last?.document ? structuredDocumentSchema.parse(last.document).catering.perGuestCents : null;
}

// The event's linked inventory items as Rentals lines (FLOW-518 AC3).
async function rentalsFromLinked(db: Db, actor: Actor, eventId: string): Promise<RentalLine[]> {
  const lines = await linkedInventoryLines(db, actor, eventId);
  const items = await rentalItems(db, lines.map((line) => line.itemId));
  return lines.filter((line) => !line.archived).map((line) => ({
    id: `rental-${line.itemId}`,
    itemId: line.itemId,
    item: line.name,
    details: line.note,
    category: items.get(line.itemId)?.category ?? "",
    unitPriceCents: line.effectivePriceCents ?? 0,
    quantity: line.quantity,
    source: line.source,
    generatedQuantity: line.source === "associated" && !line.handChanged ? line.quantity : null,
    associatedFrom: [],
  }));
}

// FLOW-518: the Add item and Add rental searches' options.
export async function structuredCatalog(db: Db, actor: Actor, id: string): Promise<StructuredCatalog> {
  await findVisibleProposal(db, actor, id);
  const menuItems = await db.select({ id: recipes.id, name: recipes.name, category: recipes.category }).from(recipes)
    .where(isNull(recipes.archivedAt)).orderBy(asc(recipes.name));
  const rentals = await db
    .select({ id: masterInventoryItems.id, name: masterInventoryItems.name, category: masterInventoryItems.category, rentalPriceCents: inventoryRentalDetails.priceCents })
    .from(masterInventoryItems)
    .leftJoin(inventoryRentalDetails, eq(inventoryRentalDetails.itemId, masterInventoryItems.id))
    .where(and(isNull(masterInventoryItems.archivedAt), eq(masterInventoryItems.kind, "rental")))
    .orderBy(asc(masterInventoryItems.name));
  return { menuItems, rentals: rentals.map((row) => ({ ...row, rentalPriceCents: row.rentalPriceCents ?? null })) };
}

// FLOW-518 AC9: the editor's Rentals with its menu items' associated rentals
// brought in (nothing is written until the version is saved).
export async function structuredRentals(db: Db, actor: Actor, id: string, input: z.output<typeof structuredRentalsInputSchema>): Promise<{ rentals: RentalLine[] }> {
  const proposal = await findVisibleProposal(db, actor, id);
  const [event] = await db.select({ guestCount: events.guestCount }).from(events).where(eq(events.id, proposal.eventId));
  const guests = event?.guestCount ?? 0;
  const wanted = input.recipeIds.length
    ? await db.select({ id: recipes.id, name: recipes.name }).from(recipes).where(and(isNull(recipes.archivedAt), inArray(recipes.id, [...new Set(input.recipeIds)])))
    : [];
  // Lines without an item (from before FLOW-518) stay as they are, first.
  const loose = input.rentals.filter((line) => !line.itemId);
  const byItem = new Map(input.rentals.filter((line) => line.itemId).map((line) => [line.itemId!, line]));
  const synced = await previewAssociatedRentals(db, guests, [...byItem.values()].map((line) => ({
    itemId: line.itemId!, quantity: line.quantity, unitPriceCents: line.unitPriceCents, note: line.details,
    source: line.source, generatedQuantity: line.generatedQuantity, associatedFrom: line.associatedFrom,
  })), wanted);
  const items = await rentalItems(db, synced.filter((line) => !byItem.has(line.itemId)).map((line) => line.itemId));
  return {
    rentals: [...loose, ...synced.map((line): RentalLine => {
      const had = byItem.get(line.itemId);
      const item = items.get(line.itemId);
      return had
        ? { ...had, quantity: line.quantity, generatedQuantity: line.generatedQuantity, associatedFrom: line.associatedFrom }
        : {
          id: `rental-${line.itemId}`, itemId: line.itemId, item: item?.name ?? "", details: "", category: item?.category ?? "",
          unitPriceCents: item?.rentalPriceCents ?? 0, quantity: line.quantity, source: line.source,
          generatedQuantity: line.generatedQuantity, associatedFrom: line.associatedFrom,
        };
    })],
  };
}

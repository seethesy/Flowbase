import { eq } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { structuredDocumentSchema, type StructuredContext, type StructuredDocument } from "../../../shared/structured-document";
import type { PublishedTemplate } from "../../../shared/document-template";
import { pictureUrls } from "../../attachments/records";
import type { Bindings } from "../../bindings";
import type { Db } from "../../db/client";
import { events, proposalVersions, users } from "../../db/schema";
import { ApiError } from "../../hono";
import { defaultPublishedTemplate, publishedTemplateVersion } from "../settings/document-templates";
import { draftValuesFor } from "./proposal-drafts";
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
    ? await db.select({ name: users.name, email: users.email, phone: users.mobile }).from(users).where(eq(users.id, event.salespersonId))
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
      // FLOW-516: the staff profile's proposal title arrives with the profile ticket.
      salesperson: person ? { name: person.name, title: "", email: person.email, phone: person.phone } : null,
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
  });
  return { ...base, versionId: null, versionNumber: null, template, document, pictures: await pictures(db, env, template, document) };
}

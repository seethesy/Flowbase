import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Actor } from "../../../shared/access";
import {
  BASE_BEO_NAME,
  BASE_PROPOSAL_NAME,
  baseContent,
  documentTypes,
  sameContent,
  templateContentSchema,
  type DocumentTemplate,
  type DocumentType,
  type PublishedTemplate,
  type TemplateContent,
  type templateCreateSchema,
  type templateDraftSchema,
  type TemplateSummary,
  type TemplateVersion,
} from "../../../shared/document-template";
import { writeAudit } from "../../audit/log";
import { pictureUrls } from "../../attachments/records";
import type { Bindings } from "../../bindings";
import type { Db, DbLike } from "../../db/client";
import { documentTemplates, documentTemplateVersions, proposalVersions, users } from "../../db/schema";
import { ApiError, notFound } from "../../hono";

// Settings › Templates (FLOW-515): structured proposal and BEO templates. The
// builder edits a template's draft; Publish stores the draft as the next
// version and makes it live. Published versions never change, so a proposal
// version made from v5 keeps v5's wording after v6 is published (AC7). Each
// document type has exactly one default template (AC5). The base default
// proposal and BEO are seeded the first time templates are read.

type Row = typeof documentTemplates.$inferSelect;
const baseNames: Record<DocumentType, string> = { proposal: BASE_PROPOSAL_NAME, beo: BASE_BEO_NAME, invoice: "Base default invoice" };

// Seeds each document type's base default once (a type with no template).
export async function ensureBaseTemplates(db: Db) {
  const present = await db.selectDistinct({ type: documentTemplates.documentType }).from(documentTemplates)
    .where(isNull(documentTemplates.archivedAt));
  const missing = documentTypes.filter((type) => !present.some((row) => row.type === type));
  if (!missing.length) return;
  await db.transaction(async (tx) => {
    // One seeder at a time.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('flowbase.document_templates.seed'))`);
    for (const type of missing) {
      const [already] = await tx.select({ id: documentTemplates.id }).from(documentTemplates)
        .where(and(eq(documentTemplates.documentType, type), isNull(documentTemplates.archivedAt))).limit(1);
      if (already) continue;
      const content = baseContent(type);
      const [template] = await tx.insert(documentTemplates)
        .values({ name: baseNames[type], documentType: type, isDefault: true, draft: content })
        .returning();
      const [version] = await tx.insert(documentTemplateVersions)
        .values({ templateId: template.id, number: 1, content })
        .returning();
      await tx.update(documentTemplates).set({ liveVersionId: version.id }).where(eq(documentTemplates.id, template.id));
    }
  });
}

async function findTemplate(db: DbLike, id: string, lock = false) {
  const query = db.select().from(documentTemplates).where(and(eq(documentTemplates.id, id), isNull(documentTemplates.archivedAt)));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound("Template");
  return row;
}

async function versionsOf(db: DbLike, templateIds: string[]) {
  if (!templateIds.length) return new Map<string, (TemplateVersion & { content: TemplateContent; templateId: string })[]>();
  const rows = await db
    .select({
      id: documentTemplateVersions.id,
      templateId: documentTemplateVersions.templateId,
      number: documentTemplateVersions.number,
      content: documentTemplateVersions.content,
      publishedAt: documentTemplateVersions.createdAt,
      publishedBy: users.name,
      usedBy: sql<number>`(select count(*)::int from ${proposalVersions} where ${proposalVersions.templateVersionId} = ${documentTemplateVersions.id})`,
    })
    .from(documentTemplateVersions)
    .leftJoin(users, eq(users.id, documentTemplateVersions.createdBy))
    .where(inArray(documentTemplateVersions.templateId, templateIds))
    .orderBy(desc(documentTemplateVersions.number));
  const found = new Map<string, (TemplateVersion & { content: TemplateContent; templateId: string })[]>();
  for (const row of rows)
    found.set(row.templateId, [...(found.get(row.templateId) ?? []), { ...row, publishedAt: row.publishedAt.toISOString(), publishedBy: row.publishedBy ?? null }]);
  return found;
}

async function present(db: DbLike, actor: Actor, row: Row, env: Partial<Bindings> = {}): Promise<DocumentTemplate> {
  const versions = (await versionsOf(db, [row.id])).get(row.id) ?? [];
  const live = versions.find((version) => version.id === row.liveVersionId) ?? null;
  const draft = templateContentSchema.parse(row.draft);
  return {
    id: row.id,
    name: row.name,
    documentType: row.documentType,
    isDefault: row.isDefault,
    draft,
    unpublished: !live || !sameContent(draft, templateContentSchema.parse(live.content)),
    liveVersion: live && { id: live.id, number: live.number, publishedAt: live.publishedAt, publishedBy: live.publishedBy, usedBy: live.usedBy },
    versions: versions.map(({ id, number, publishedAt, publishedBy, usedBy }) => ({ id, number, publishedAt, publishedBy, usedBy })),
    updatedAt: row.updatedAt.toISOString(),
    pictures: await pictureUrls(db, actor, env, [draft.style.logo, draft.style.watermark].flatMap((one) => (one ? [one.attachmentId] : []))),
  };
}

export async function listTemplates(db: Db): Promise<TemplateSummary[]> {
  await ensureBaseTemplates(db);
  const rows = await db.select().from(documentTemplates).where(isNull(documentTemplates.archivedAt))
    .orderBy(asc(documentTemplates.documentType), desc(documentTemplates.isDefault), asc(documentTemplates.name));
  const versions = await versionsOf(db, rows.map((row) => row.id));
  return rows.map((row) => {
    const live = versions.get(row.id)?.find((version) => version.id === row.liveVersionId);
    return {
      id: row.id,
      name: row.name,
      documentType: row.documentType,
      isDefault: row.isDefault,
      liveNumber: live?.number ?? null,
      unpublished: !live || !sameContent(templateContentSchema.parse(row.draft), templateContentSchema.parse(live.content)),
    };
  });
}

export async function getTemplate(db: Db, actor: Actor, id: string, env: Partial<Bindings> = {}) {
  await ensureBaseTemplates(db);
  return present(db, actor, await findTemplate(db, id), env);
}

export async function createTemplate(db: Db, actor: Actor, input: z.output<typeof templateCreateSchema>, env: Partial<Bindings> = {}) {
  await ensureBaseTemplates(db);
  let content = baseContent(input.documentType);
  if (input.copyFrom) {
    const source = await findTemplate(db, input.copyFrom);
    if (source.documentType !== input.documentType)
      throw new ApiError(400, "VALIDATION_ERROR", "Copy a template of the same document type.");
    content = templateContentSchema.parse(source.draft);
  }
  const row = await db.transaction(async (tx) => {
    const [made] = await tx.insert(documentTemplates)
      .values({ name: input.name, documentType: input.documentType, isDefault: false, draft: content, createdBy: actor.userId, updatedBy: actor.userId })
      .returning();
    await writeAudit(tx, actor, { entityType: "document_template", entityId: made.id, action: "create", before: null, after: { name: made.name, documentType: made.documentType } });
    return made;
  });
  return present(db, actor, row, env);
}

export async function saveTemplateDraft(db: Db, actor: Actor, id: string, input: z.output<typeof templateDraftSchema>, env: Partial<Bindings> = {}) {
  const row = await db.transaction(async (tx) => {
    const before = await findTemplate(tx, id, true);
    if (input.updatedAt && new Date(input.updatedAt).getTime() !== before.updatedAt.getTime())
      throw new ApiError(409, "STALE_RECORD", "Someone else changed this template. Reload it and make your change again.");
    const [after] = await tx.update(documentTemplates)
      .set({ name: input.name, draft: input.content, updatedBy: actor.userId, updatedAt: sql`now()` })
      .where(eq(documentTemplates.id, id))
      .returning();
    await writeAudit(tx, actor, {
      entityType: "document_template", entityId: id, action: "update",
      before: { name: before.name, draft: before.draft }, after: { name: after.name, draft: after.draft },
    });
    return after;
  });
  return present(db, actor, row, env);
}

// Publish (AC2): the draft becomes the next version and the live one.
export async function publishTemplate(db: Db, actor: Actor, id: string, env: Partial<Bindings> = {}) {
  const row = await db.transaction(async (tx) => {
    const before = await findTemplate(tx, id, true);
    const content = templateContentSchema.parse(before.draft);
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${documentTemplateVersions.number}), 0)::int` })
      .from(documentTemplateVersions).where(eq(documentTemplateVersions.templateId, id));
    const [version] = await tx.insert(documentTemplateVersions)
      .values({ templateId: id, number: last + 1, content, createdBy: actor.userId, updatedBy: actor.userId })
      .returning();
    const [after] = await tx.update(documentTemplates)
      .set({ liveVersionId: version.id, updatedBy: actor.userId, updatedAt: sql`now()` })
      .where(eq(documentTemplates.id, id)).returning();
    await writeAudit(tx, actor, {
      entityType: "document_template", entityId: id, action: "update",
      before: { liveVersion: last || null }, after: { liveVersion: version.number },
    });
    return after;
  });
  return present(db, actor, row, env);
}

// AC5: a type always has exactly one default.
export async function setDefaultTemplate(db: Db, actor: Actor, id: string, env: Partial<Bindings> = {}) {
  const row = await db.transaction(async (tx) => {
    const target = await findTemplate(tx, id, true);
    if (!target.liveVersionId)
      throw new ApiError(409, "NOT_PUBLISHED", "Publish this template before making it the default.");
    if (target.isDefault) return target;
    await tx.update(documentTemplates).set({ isDefault: false, updatedBy: actor.userId, updatedAt: sql`now()` })
      .where(and(eq(documentTemplates.documentType, target.documentType), eq(documentTemplates.isDefault, true), ne(documentTemplates.id, id)));
    const [after] = await tx.update(documentTemplates).set({ isDefault: true, updatedBy: actor.userId, updatedAt: sql`now()` })
      .where(eq(documentTemplates.id, id)).returning();
    await writeAudit(tx, actor, { entityType: "document_template", entityId: id, action: "update", before: { isDefault: false }, after: { isDefault: true } });
    return after;
  });
  return present(db, actor, row, env);
}

// The default template's live version for a document type (FLOW-517's New
// from template).
export async function defaultPublishedTemplate(db: Db, type: DocumentType): Promise<PublishedTemplate> {
  await ensureBaseTemplates(db);
  const [row] = await db
    .select({ template: documentTemplates, version: documentTemplateVersions })
    .from(documentTemplates)
    .innerJoin(documentTemplateVersions, eq(documentTemplateVersions.id, documentTemplates.liveVersionId))
    .where(and(eq(documentTemplates.documentType, type), eq(documentTemplates.isDefault, true), isNull(documentTemplates.archivedAt)))
    .limit(1);
  if (!row) throw new ApiError(409, "TEMPLATE_REQUIRED", "There is no default template yet. Ask the Admin to publish one in Settings › Templates.");
  return published(row.template, row.version);
}

// FLOW-742: whether a default published template of the type exists (the base
// one is seeded on first use, as for defaultPublishedTemplate).
export async function hasDefaultTemplate(db: Db, type: DocumentType): Promise<boolean> {
  await ensureBaseTemplates(db);
  const [row] = await db.select({ id: documentTemplates.id }).from(documentTemplates)
    .where(and(eq(documentTemplates.documentType, type), eq(documentTemplates.isDefault, true),
      isNotNull(documentTemplates.liveVersionId), isNull(documentTemplates.archivedAt)))
    .limit(1);
  return Boolean(row);
}

export async function publishedTemplateVersion(db: DbLike, versionId: string): Promise<PublishedTemplate> {
  const [row] = await db
    .select({ template: documentTemplates, version: documentTemplateVersions })
    .from(documentTemplateVersions)
    .innerJoin(documentTemplates, eq(documentTemplates.id, documentTemplateVersions.templateId))
    .where(eq(documentTemplateVersions.id, versionId));
  if (!row) throw notFound("Template version");
  return published(row.template, row.version);
}

const published = (template: Row, version: typeof documentTemplateVersions.$inferSelect): PublishedTemplate => ({
  id: version.id,
  templateId: template.id,
  name: template.name,
  documentType: template.documentType,
  number: version.number,
  content: templateContentSchema.parse(version.content),
});

// How many versions a template has (tests and the builder's list).
export const templateVersionCount = async (db: DbLike, id: string) =>
  (await db.select({ n: count() }).from(documentTemplateVersions).where(eq(documentTemplateVersions.templateId, id)))[0].n;

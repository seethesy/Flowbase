import { and, desc, eq, sql } from "drizzle-orm";
import type { AuditEntity } from "../../shared/audit";
import { id } from "../../shared/schema-primitives";
import {
  groupSittings,
  VERSION_PAGE_SIZE,
  type VersionContent,
  type VersionEntry,
  type VersionKind,
  type VersionRow,
} from "../../shared/version-history";
import type { DbLike } from "../db/client";
import { auditLog, users } from "../db/schema";
import { ApiError, notFound } from "../hono";
import type { Page } from "../records/core/paging";

// Version history of one rich-text field, read from the record's audit rows
// (shared/version-history.ts groups them into sittings). Only the rows' kinds
// and times are read for the list; a version's text is read when it is opened.

export type VersionSource = {
  entityType: AuditEntity;
  entityId: string;
  // The snapshot field holding the text (`content`, `eventNotes`).
  field: string;
  // Only rows that changed the field; otherwise the record's other changes
  // (renames, pins, deletes) are listed too.
  fieldOnly?: boolean;
  // The marker a restore writes beside the field: the time of the version it
  // brought back.
  restoredKey: string;
};

const CHUNK = 200;
const invalidCursor = () => new ApiError(400, "INVALID_REQUEST", "That page of results is no longer valid. Reload the list.");

const changed = (key: string) => sql<boolean>`(${auditLog.changes} -> ${key}::text) is not null`;
const after = (key: string) => sql<string | null>`${auditLog.changes} -> ${key}::text ->> 'after'`;
const ofSource = (source: VersionSource) =>
  and(eq(auditLog.entityType, source.entityType), eq(auditLog.entityId, source.entityId), source.fieldOnly ? changed(source.field) : undefined);

function kindOf(row: { action: string; hasField: boolean; title: string | null; pinned: string | null; access: boolean; restoredFrom: string | null }): VersionKind {
  if (row.action === "create") return "create";
  if (row.action === "archive") return "archive";
  if (row.action === "restore") return "unarchive";
  if (row.restoredFrom) return "restore";
  if (row.hasField) return "edit";
  if (row.title) return "rename";
  if (row.pinned !== null) return row.pinned === "true" ? "pin" : "unpin";
  if (row.access) return "access";
  return "change";
}

// Rows older than `cursor` (an audit row id), newest first.
async function versionRows(db: DbLike, source: VersionSource, cursor: string | undefined, limit: number): Promise<VersionRow[]> {
  const rows = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      at: auditLog.createdAt,
      actorId: auditLog.createdBy,
      actorName: sql<string | null>`coalesce(nullif(${users.name}, ''), ${users.email})`,
      hasField: changed(source.field),
      title: after("title"),
      pinned: after("pinned"),
      access: changed("editRoles"),
      restoredFrom: after(source.restoredKey),
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.createdBy))
    .where(and(
      ofSource(source),
      cursor
        ? sql`(${auditLog.createdAt}, ${auditLog.id}) < (select created_at, id from audit_log where id = ${cursor})`
        : undefined,
    ))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    at: row.at.toISOString(),
    actorId: row.actorId,
    actorName: row.actorName,
    kind: kindOf(row),
    title: row.title,
    restoredFrom: row.restoredFrom,
    hasVersion: row.hasField,
  }));
}

// One page of entries (VERSION_PAGE_SIZE), newest first. The cursor is the
// oldest audit row of the page's last entry: an entry is complete once the
// next one has started, so rows are read in chunks until one more entry shows.
export async function listVersions(db: DbLike, source: VersionSource, cursor?: string): Promise<Page<VersionEntry>> {
  if (cursor !== undefined && !id.safeParse(cursor).success) throw invalidCursor();
  const rows: VersionRow[] = [];
  let from = cursor;
  for (;;) {
    const chunk = await versionRows(db, source, from, CHUNK);
    rows.push(...chunk);
    if (chunk.length < CHUNK || groupSittings(rows).length > VERSION_PAGE_SIZE) break;
    from = chunk[chunk.length - 1].id;
  }
  const entries = groupSittings(rows);
  const kept = entries.slice(0, VERSION_PAGE_SIZE);
  if (entries.length <= VERSION_PAGE_SIZE) return { rows: kept, next: null };
  const used = kept.reduce((total, entry) => total + entry.saves, 0);
  return { rows: kept, next: rows[used - 1].id };
}

// The field's text after one of the record's audit rows (a version's id).
export async function readVersion(db: DbLike, source: VersionSource, versionId: string): Promise<VersionContent> {
  if (!id.safeParse(versionId).success) throw notFound("Version");
  const [row] = await db
    .select({ id: auditLog.id, at: auditLog.createdAt, content: sql<unknown>`${auditLog.changes} -> ${source.field}::text -> 'after'` })
    .from(auditLog)
    .where(and(eq(auditLog.id, versionId), ofSource(source), changed(source.field)));
  if (!row) throw notFound("Version");
  return { id: row.id, at: row.at.toISOString(), content: row.content ?? null };
}

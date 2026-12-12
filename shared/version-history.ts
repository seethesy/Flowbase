import { z } from "zod";
import { id, timestamp } from "./schema-primitives";
import { formatBusinessDate, formatBusinessDateTime, formatBusinessInstant } from "./time";

// Version history of one rich-text field (a notes doc's body, an event's
// notes), read from the record's audit rows: every save already stores the
// text before and after, so history reaches back to edits made before this
// list existed. Consecutive saves of the field by the same person with no gap
// over 30 minutes are one sitting; anything else (a rename, a pin, a restore)
// is its own entry. Each sitting's version is the text at its end.

export const SITTING_GAP_MS = 30 * 60_000;
// Entries per page of a history list.
export const VERSION_PAGE_SIZE = 20;

export const versionKinds = ["create", "edit", "restore", "rename", "pin", "unpin", "archive", "unarchive", "access", "change"] as const;
export type VersionKind = (typeof versionKinds)[number];
// Entries whose audit row holds the field's text, so they can be viewed and restored.
const withVersion = new Set<VersionKind>(["create", "edit", "restore"]);

// One audit row, as the history reads it.
export type VersionRow = {
  id: string;
  at: string;
  actorId: string | null;
  actorName: string | null;
  kind: VersionKind;
  // The new title, for a rename.
  title?: string | null;
  // The time of the version a restore brought back.
  restoredFrom?: string | null;
  // Whether the row holds the field's text (default: by kind). A restore of
  // the text already there changed nothing to show.
  hasVersion?: boolean;
};

export const versionEntrySchema = z.object({
  // The newest audit row of the entry: its version's id.
  id,
  kind: z.enum(versionKinds),
  actorId: id.nullable(),
  actorName: z.string().nullable(),
  // The first and last save of the sitting (the same for a single change).
  from: timestamp,
  to: timestamp,
  saves: z.number().int().positive(),
  title: z.string().nullable(),
  restoredFrom: timestamp.nullable(),
  hasVersion: z.boolean(),
});
export type VersionEntry = z.infer<typeof versionEntrySchema>;

// One version's text, read-only. Null: the field was empty.
export const versionContentSchema = z.object({ id, at: timestamp, content: z.unknown() });
export type VersionContent = z.infer<typeof versionContentSchema>;

// Restoring a version saves it as a new save, version-checked like any save.
export const versionRestoreSchema = z
  .object({ updatedAt: timestamp, force: z.boolean().optional() })
  .strict();
export type VersionRestore = z.infer<typeof versionRestoreSchema>;

const joins = (newer: VersionRow, older: VersionRow) =>
  newer.kind === "edit" && older.kind === "edit" && newer.actorId === older.actorId &&
  Date.parse(newer.at) - Date.parse(older.at) <= SITTING_GAP_MS;

// Rows newest first, grouped into entries newest first. Only an unbroken run of
// edits joins: a rename or pin between two saves starts a new sitting.
export function groupSittings(rows: VersionRow[]): VersionEntry[] {
  const entries: VersionEntry[] = [];
  let previous: VersionRow | null = null;
  for (const row of rows) {
    const last = entries[entries.length - 1];
    if (last && previous && joins(previous, row)) {
      last.from = row.at;
      last.saves += 1;
    } else {
      entries.push({
        id: row.id, kind: row.kind, actorId: row.actorId, actorName: row.actorName,
        from: row.at, to: row.at, saves: 1, title: row.title ?? null, restoredFrom: row.restoredFrom ?? null,
        hasVersion: row.hasVersion ?? withVersion.has(row.kind),
      });
    }
    previous = row;
  }
  return entries;
}

// "Dec 11, 2026, 2:05 PM – 2:40 PM" in New York time; one time for a single
// save, both dates when the sitting crosses midnight.
export function sittingTime(entry: Pick<VersionEntry, "from" | "to">): string {
  const start = formatBusinessDateTime(entry.from);
  if (formatBusinessInstant(entry.from) === formatBusinessInstant(entry.to) && formatBusinessDate(entry.from) === formatBusinessDate(entry.to)) return start;
  const end = formatBusinessDate(entry.from) === formatBusinessDate(entry.to) ? formatBusinessInstant(entry.to) : formatBusinessDateTime(entry.to);
  return `${start} – ${end}`;
}

import { fieldDef, fieldRegistry, type SourceKey } from "./fields";
import type { CardConfig } from "./layout";

// A record picker on a Fields organizer (FLOW-585). On a page that isn't its
// source's record page (a dashboard, a list), a Fields organizer has no record
// to show; with "Show a record picker" on, each viewer picks one. The picker
// searches the source's own list as the viewer, so it lists only records the
// viewer may see, and the organizer then loads that record's detail.
//
// Every source with records of its own can be picked from, named here as one
// record. Working Staff (who is on shift now) and the Settings sources have no
// record list, so they offer no picker.
export const recordPickerNouns: Partial<Record<SourceKey, string>> = {
  events: "an event",
  leads: "a lead",
  clients: "a client",
  proposals: "a proposal",
  tasks: "a task",
  sops: "an SOP",
  recipes: "a recipe",
  inventory: "an item",
  staff: "a staff member",
  venues: "a venue",
  vendors: "a vendor",
  documents: "a document",
};

type PickerCard = Pick<CardConfig, "source" | "display"> & { picker?: boolean; organizer?: CardConfig["organizer"] };

// The source a Fields organizer could pick a record from: a main list shown as
// boxes, of a source with records. Null for anything else.
export function pickerSource(card: PickerCard): SourceKey | null {
  // A Card or Note organizer (FLOW-580) shows content, not a record.
  if (card.organizer || card.source.type !== "list" || card.display.type !== "boxes") return null;
  return recordPickerNouns[card.source.list] ? card.source.list : null;
}

// Whether the Content tab offers "Show a record picker": not on the source's
// own record page, where the organizer shows that page's record.
export function recordPickerOffered(card: PickerCard, recordSource: SourceKey | null): boolean {
  const source = pickerSource(card);
  return source !== null && source !== recordSource;
}

// The source a viewer picks from on this page, or null when the organizer
// shows no picker.
export const recordPickerShown = (card: PickerCard, recordSource: SourceKey | null): SourceKey | null =>
  card.picker && recordPickerOffered(card, recordSource) ? pickerSource(card) : null;

// The search behind the picker: up to `take` records whose name contains the
// typed text, by name, with only the name field.
export const PICKER_ROWS = 20;
export function recordPickerSearchPath(source: SourceKey, text: string): string {
  const def = fieldRegistry[source];
  const params = new URLSearchParams({ fields: def.titleField, take: String(PICKER_ROWS) });
  const query = text.trim();
  if (query) params.set("where", JSON.stringify([{ field: def.titleField, op: "contains", value: query.slice(0, 200) }]));
  if (fieldDef(source, def.titleField)?.sortable) params.set("orderBy", `${def.titleField}:asc`);
  return `${def.listPath}?${params}`;
}

// The picked record's detail, with the organizer's fields and its name.
export function recordPickerDetailPath(source: SourceKey, id: string, fields: readonly string[]): string {
  const def = fieldRegistry[source];
  const params = new URLSearchParams({ fields: [...new Set([...fields, def.titleField])].join(",") });
  return `${def.detailPath(id)}?${params}`;
}

// The viewer's last pick, per person, page and organizer, on this device.
export const recordPickKey = (userId: string, pageKey: string, cardId: string) => `flowbase.record-pick.${userId}.${pageKey}.${cardId}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isRecordId = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

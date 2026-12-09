import { z } from "zod";
import type { SourceKey } from "./fields";

// FLOW-600: one shared choice per record page, saved with the page layout.
export const MAX_GLANCE_FIELDS = 6;
export const glanceFieldsSchema = z.array(z.string().min(1)).max(MAX_GLANCE_FIELDS)
  .refine((fields) => new Set(fields).size === fields.length, "Choose each field only once.");
// Each record page's code default (FLOW-601, FLOW-607 to FLOW-609).
export const glanceDefaults: Partial<Record<SourceKey, readonly string[]>> = {
  // FLOW-720: the date, venue, guests and client are in the event page's
  // header line, so its glance keeps only Staff and Readiness.
  events: ["staff", "readiness"],
  clients: ["kind", "assignedSalespersonId", "eventCount", "lastContactAt"],
  venues: ["jurisdiction", "eventsHeld", "nextEvent"],
  vendors: ["orderCutoff", "deliveryDays", "minimumOrderCents", "leadTimeDays"],
  inventory: ["totalQuantity", "freeThisMonth", "outOnEvents", "rentalPrice", "replacementCost", "itemType"],
  recipes: ["category", "yield", "costPerServing"],
  sops: ["owner", "version", "updatedAt"],
  // FLOW-805: Skills in place of Status, which the header already shows.
  staff: ["role", "positions", "skills", "mobile", "email", "drives"],
  tasks: ["status", "dueAt", "assignees", "eventTitle", "overseer"],
  // FLOW-611, FLOW-634: the proposal page. FLOW-743: its Status shows once, as
  // the header's bubble.
  proposals: ["event", "client", "total", "currentVersion", "beo"],
};
// Record pages with an At a glance whose record has a field source but no
// "This record" cards (recordPages in shared/layout.ts): the source the
// glance's fields come from.
export const glancePages: Partial<Record<string, SourceKey>> = {
  "tasks.detail": "tasks",
  "recipes.detail": "recipes",
  "sops.detail": "sops",
};
export function glanceFields(source: SourceKey, saved?: readonly string[]): readonly string[] {
  return saved ?? glanceDefaults[source] ?? [];
}

import { z } from "zod";
import type { SourceKey } from "./fields";

// FLOW-600: one shared choice per record page, saved with the page layout.
export const MAX_GLANCE_FIELDS = 6;
export const glanceFieldsSchema = z.array(z.string().min(1)).max(MAX_GLANCE_FIELDS)
  .refine((fields) => new Set(fields).size === fields.length, "Choose each field only once.");
export const glanceDefaults: Partial<Record<SourceKey, readonly string[]>> = {
  events: ["date", "client", "address", "guestCount", "staff", "readiness"],
  // FLOW-611, FLOW-634: the proposal page.
  proposals: ["event", "client", "stage", "total", "currentVersion", "beo"],
};
export function glanceFields(source: SourceKey, saved?: readonly string[]): readonly string[] {
  return saved ?? glanceDefaults[source] ?? [];
}

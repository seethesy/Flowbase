import { z } from "zod";
import { id, timestamp } from "./schema-primitives";
import type { Action } from "./policy";

// Bulk delete with Undo (FLOW-260). Deleting archives the record and marks it
// deleted in `deletions` (who and when); it is hidden even from the Show archived
// lists, and an Admin can restore it from Settings › Archived (A1). Only the
// purgeable types below can also be deleted permanently (FLOW-400).
export const deletableEntities = [
  "lead",
  "client",
  "venue",
  "event",
  "vendor",
  "inventory_item",
  "recipe",
  // The staff directory and SOPs tabs (FLOW-270).
  "staff_member",
  "sop",
  // The Events screen's BEOs tab (FLOW-288): approved BEOs are skipped.
  "beo",
  // The Purchasing tab (FLOW-300): only Draft, Rejected and Cancelled lists.
  "order_list",
  // FLOW-400: a proposal with its versions (Admin and the record's salesperson).
  "proposal",
] as const;
export const deletableEntitySchema = z.enum(deletableEntities);
export type DeletableEntity = z.infer<typeof deletableEntitySchema>;

// FLOW-400: deleted records an Admin can also delete permanently from Settings ›
// Archived, which removes their files from storage; they can't be restored after.
export const purgeableEntities = ["proposal"] as const satisfies readonly DeletableEntity[];
export type PurgeableEntity = (typeof purgeableEntities)[number];
export const isPurgeable = (entityType: DeletableEntity): entityType is PurgeableEntity =>
  (purgeableEntities as readonly string[]).includes(entityType);

export const deletableLabels: Record<DeletableEntity, string> = {
  lead: "Lead",
  client: "Client",
  venue: "Venue",
  event: "Event",
  vendor: "Vendor",
  inventory_item: "Inventory item",
  recipe: "Recipe",
  staff_member: "Staff member",
  sop: "SOP",
  beo: "BEO",
  order_list: "Order list",
  proposal: "Proposal",
};

// Anyone who can edit a record can delete it (Art, 2026-11-20).
export const deletePermission: Record<DeletableEntity, Action> = {
  lead: "leads.update",
  client: "clients.write",
  venue: "venues.write",
  event: "events.write",
  vendor: "inventory.write",
  inventory_item: "inventory.write",
  recipe: "recipes.write",
  staff_member: "users.manage",
  sop: "sops.write",
  // Editing a BEO needs events.write, as on the BEO page.
  beo: "events.write",
  order_list: "order_lists.write",
  // FLOW-400 A1: further limited to the Admin and the record's salesperson.
  proposal: "proposals.write",
};

export const MAX_BULK_DELETE = 100;
export const bulkDeleteSchema = z.object({
  entityType: deletableEntitySchema,
  ids: z.array(id).min(1).max(MAX_BULK_DELETE),
});
export type BulkDelete = z.infer<typeof bulkDeleteSchema>;

export const deleteResultSchema = z.object({
  deleted: z.array(id),
  skipped: z.array(z.object({ id, name: z.string(), reason: z.string() })),
});
export type DeleteResult = z.infer<typeof deleteResultSchema>;

export const deletedRecordSchema = z.object({
  id,
  entityType: deletableEntitySchema,
  entityId: id,
  name: z.string(),
  deletedAt: timestamp,
  deletedBy: z.object({ id, name: z.string() }).nullable(),
});
export type DeletedRecord = z.infer<typeof deletedRecordSchema>;

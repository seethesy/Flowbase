import { z } from "zod";
import { clientSchema, eventSchema } from "./core-records";

// The event hub (FLOW-57): one route per event that gathers everything about it.
// Sections are listed in display order. A section appears only once its module
// exists and the viewer may see it; each module ticket adds its own.
export const hubSectionSchema = z.enum([
  "details",
  "client",
  "proposal",
  "booking",
  // The payment schedule and payments received (FLOW-131), for FT+ users who may
  // see the event's financials.
  "payments",
  "beo",
  "pull_list",
  // The kitchen's view of the event (FLOW-137).
  "kitchen_menu",
  // Equipment holds, conflicts and consumable needs (FLOW-76/77/85).
  "inventory",
  "tasks",
  "production",
  "timeline",
  "staff",
  "trucks",
  // Post-event closeout and returns (FLOW-157).
  "closeout",
  "files",
  "history",
]);
export type HubSection = z.infer<typeof hubSectionSchema>;

export const eventHubSchema = z.object({
  event: eventSchema,
  // null when the viewer can't see the client record (the event still names it).
  client: clientSchema.nullable(),
  sections: z.array(hubSectionSchema),
  canEdit: z.boolean(),
  // Admin or the event's salesperson (FLOW-56).
  canChangeStatus: z.boolean(),
});
export type EventHub = z.infer<typeof eventHubSchema>;

// The Event Details Documents buttons (FLOW-379, FLOW-447): one link per
// document type for this event. allowed is false when the viewer may not see
// that type; url is null when there is nothing to open yet. Each url is an app
// path (FLOW-447 never links a file directly), so external is false.
// FLOW-681: the Documents menu adds the Invoice, and a missing Proposal, BEO or
// Invoice is creatable when the viewer may make it (one click makes it from its
// default template and opens it).
export const eventDocTypes = ["proposal", "contract", "payment", "beo", "invoice"] as const;
export type EventDocType = (typeof eventDocTypes)[number];
export const creatableEventDocTypes = ["proposal", "beo", "invoice"] as const;
export type CreatableEventDocType = (typeof creatableEventDocTypes)[number];
export const creatableEventDocTypeSchema = z.enum(creatableEventDocTypes);
export const eventDocLinkSchema = z.object({
  allowed: z.boolean(),
  url: z.string().nullable(),
  external: z.boolean(),
  more: z.number().int().nonnegative().optional(),
  // FLOW-681: nothing yet, and the viewer may create it from the menu.
  creatable: z.boolean().optional(),
  // FLOW-695: the Documents menu's grey state for one that exists: its version
  // (a proposal's "v3", an invoice's number; a BEO has none) and when it last
  // changed.
  version: z.string().nullable().optional(),
  at: z.string().nullable().optional(),
});
export type EventDocLink = z.infer<typeof eventDocLinkSchema>;
export const eventDocsSchema = z.object({
  proposal: eventDocLinkSchema,
  contract: eventDocLinkSchema,
  payment: eventDocLinkSchema,
  beo: eventDocLinkSchema,
  invoice: eventDocLinkSchema,
});
export type EventDocs = z.infer<typeof eventDocsSchema>;

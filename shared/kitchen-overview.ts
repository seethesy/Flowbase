import { z } from "zod";
import { id } from "./schema-primitives";

// Kitchen › Overview (FLOW-293, FLOW-404): every menu item of every event from
// today through the next 14 days (New York time) at Negotiation or later, one
// row per event kitchen line: who in the kitchen works on it, how far along it
// is, and its notes.
export const KITCHEN_OVERVIEW_DAYS = 14;

// Progress of a menu item (FLOW-404); a new line starts at Not started.
export const kitchenProgresses = ["not_started", "in_progress", "done"] as const;
export const kitchenProgressSchema = z.enum(kitchenProgresses);
export type KitchenProgress = z.infer<typeof kitchenProgressSchema>;
export const kitchenProgressLabels: Record<KitchenProgress, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  done: "Done",
};

export const kitchenOverviewRowSchema = z.object({
  lineId: id,
  eventId: id,
  eventTitle: z.string(),
  // The event's New York date, and the food ready time: when food leaves the
  // kitchen, falling back to the event start ("HH:MM").
  date: z.string(),
  foodReadyTime: z.string(),
  guestCount: z.number().int().nullable(),
  menuItem: z.string(),
  course: z.string(),
  // The line's planned quantity; null when not set.
  servingSize: z.number().nullable(),
  specialRequests: z.string(),
  allergies: z.array(z.string()),
  // The line's notes (FLOW-404), the same text as Special requests.
  notes: z.string(),
  // Who works on it (FLOW-404): kitchen staff user ids.
  assigneeIds: z.array(id),
  progress: kitchenProgressSchema,
});
export type KitchenOverviewRow = z.infer<typeof kitchenOverviewRowSchema>;

export const kitchenOverviewSchema = z.object({
  rows: z.array(kitchenOverviewRowSchema),
  // Active Kitchen Lead and Kitchen Staff users (custom roles based on them
  // too), plus anyone already on a row shown, by name. `kitchen` is false for
  // someone shown only because they are already on a row: not offered again.
  staff: z.array(z.object({ id, name: z.string(), kitchen: z.boolean().optional() })),
  // May change Who, Progress and Notes (the people who edit the kitchen menu).
  canEdit: z.boolean(),
});
export type KitchenOverview = z.infer<typeof kitchenOverviewSchema>;

// PATCH /api/kitchen/lines/:id (FLOW-404): any of Who, Progress and Notes.
export const kitchenLineInputSchema = z
  .object({
    assigneeIds: z.array(id).max(30).optional(),
    progress: kitchenProgressSchema.optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict();
export type KitchenLineInput = z.infer<typeof kitchenLineInputSchema>;
export const kitchenLineResultSchema = z.object({
  lineId: id,
  assigneeIds: z.array(id),
  progress: kitchenProgressSchema,
  notes: z.string(),
});

// Kitchen roles (FLOW-404: Who offers only people in these roles, or in a
// custom role based on one). A staff position counts elsewhere when its name
// says Kitchen.
export const kitchenRoles = ["kitchen_lead", "kitchen_staff"] as const;
export const isKitchenPosition = (position: string) => /kitchen/i.test(position);

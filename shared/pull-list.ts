import { z } from "zod";
import { id, localDate, text, timestamp } from "./schema-primitives";

// The inventory pull list (FLOW-134): everything to pull from inventory for one
// event, grouped like the BEO's equipment lists (Q-27).
export const pullGroups = ["kitchen_equipment", "decor", "supplies"] as const;
export const pullGroupSchema = z.enum(pullGroups);
export type PullGroup = z.infer<typeof pullGroupSchema>;
export const pullGroupLabels: Record<PullGroup, string> = {
  kitchen_equipment: "Kitchen equipment",
  decor: "Decor",
  supplies: "Supplies",
};
export const isBuiltInPullGroup = (key: string): key is PullGroup =>
  (pullGroups as readonly string[]).includes(key);

// FLOW-440: a line's group is one of the built-in groups or the id of a custom
// group the event's pull list added. The list's layout keeps the group order,
// which groups are hidden (left off the card, its print view and the BEO) and
// the custom groups.
export const pullGroupKeySchema = z.string().trim().min(1).max(64);
export const pullCustomGroupSchema = z.object({ id, name: z.string().trim().min(1, "Name the group.").max(60) });
export const pullGroupLayoutSchema = z.object({
  order: z.array(pullGroupKeySchema).max(100).default([]),
  hidden: z.array(pullGroupKeySchema).max(100).default([]),
  custom: z.array(pullCustomGroupSchema).max(50).default([]),
});
export type PullGroupLayout = z.infer<typeof pullGroupLayoutSchema>;
export const emptyPullGroupLayout: PullGroupLayout = { order: [], hidden: [], custom: [] };

export type OrderedPullGroup = { key: string; label: string; custom: boolean; hidden: boolean };
// The groups in their saved order; groups the order doesn't name yet (a new
// custom group, or every group before anyone reordered) follow in default order.
export function orderedPullGroups(layout: PullGroupLayout): OrderedPullGroup[] {
  const all: OrderedPullGroup[] = [
    ...pullGroups.map((key) => ({ key, label: pullGroupLabels[key], custom: false, hidden: false })),
    ...layout.custom.map((group) => ({ key: group.id, label: group.name, custom: true, hidden: false })),
  ];
  const byKey = new Map(all.map((group) => [group.key, group]));
  const hidden = new Set(layout.hidden);
  const keys = [...new Set([...layout.order.filter((key) => byKey.has(key)), ...all.map((group) => group.key)])];
  return keys.map((key) => ({ ...byKey.get(key)!, hidden: hidden.has(key) }));
}

export const pullStatuses = ["to_pull", "pulled", "loaded", "returned"] as const;
export const pullStatusSchema = z.enum(pullStatuses);
export type PullStatus = z.infer<typeof pullStatusSchema>;
export const pullStatusLabels: Record<PullStatus, string> = {
  to_pull: "To pull",
  pulled: "Pulled",
  loaded: "Loaded",
  returned: "Returned",
};

// Rental items go to Decor when their subtype says so and to Kitchen equipment
// otherwise (equipment, furniture, linen, tableware, glassware, bar); consumables
// are Supplies.
export function pullGroupOf(item: { kind: string; subtype: string | null }): PullGroup {
  if (item.kind === "consumable") return "supplies";
  return item.subtype === "decor" ? "decor" : "kitchen_equipment";
}

// A quantity of null is "TBD" (the sample BEO's "#_" and "MUCHO"): flagged until
// a number is entered.
const quantitySchema = z.number().finite().min(0).max(1_000_000).nullable();

// FLOW-378: a line is an item from the current Inventory List (picked from the
// list) or, for something not in it, a free-text name. FLOW-478: a typed-name
// line is "not linked" and carries a warning on the card.
export const pullLineInputSchema = z
  .object({
    group: pullGroupKeySchema,
    itemId: id.nullable().default(null),
    // A line for something not in the Inventory List.
    name: text(200).default(""),
    sectionId: id.nullable().default(null),
    quantity: quantitySchema.default(null),
    notes: text(1000).default(""),
    // Where it is unloaded on site (FLOW-361).
    unload: text(100).default(""),
    // Goes out the day before.
    setupDay: z.boolean().default(false),
  })
  .refine((line) => line.itemId !== null || line.name.trim() !== "", {
    message: "Pick an item or enter a name.",
    path: ["itemId"],
  });
export type PullLineInput = z.input<typeof pullLineInputSchema>;

export const pullLineUpdateSchema = z
  .object({
    // FLOW-440: move the line to another group.
    group: pullGroupKeySchema,
    sectionId: id.nullable(),
    quantity: quantitySchema,
    notes: text(1000),
    unload: text(100),
    setupDay: z.boolean(),
  })
  .partial()
  .strict();
export type PullLineUpdate = z.infer<typeof pullLineUpdateSchema>;

export const pullLineStatusInputSchema = z.object({ status: pullStatusSchema });

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time.");
export const pullScheduleInputSchema = z
  .object({
    // New York date and time to start pulling, and who pulls.
    date: localDate.nullable(),
    time: time.nullable(),
    pullerId: id.nullable(),
  })
  .refine((value) => (value.date === null) === (value.time === null), {
    message: "Enter both a date and a time, or neither.",
    path: ["time"],
  });
export type PullScheduleInput = z.infer<typeof pullScheduleInputSchema>;

export const pullSuggestions = ["order", "sub_rent", "substitute"] as const;
export const pullSuggestionLabels: Record<(typeof pullSuggestions)[number], string> = {
  order: "Order more",
  sub_rent: "Sub-rent from a vendor",
  substitute: "Substitute another item",
};

export const pullLineSchema = z.object({
  id,
  truckId: id.nullable(),
  group: z.string(),
  itemId: id.nullable(),
  name: z.string(),
  sectionId: id.nullable(),
  sectionName: z.string().nullable(),
  // null is TBD.
  quantity: z.number().nullable(),
  tbd: z.boolean(),
  notes: z.string(),
  unload: z.string(),
  status: pullStatusSchema,
  setupDay: z.boolean(),
  // Built from the proposal rather than added by hand.
  generated: z.boolean(),
  // Changed by hand since it was generated.
  edited: z.boolean(),
  // Who moved it to its current status, and when.
  statusBy: z.string().nullable(),
  statusAt: timestamp.nullable(),
  // FLOW-479: the viewer may remove it (the Admin any line; anyone else a line
  // they added by hand that is still To pull).
  canRemove: z.boolean(),
  // The event can't get this much of the item (an open conflict), with the ways out.
  shortfall: z.number().nullable(),
  suggestions: z.array(z.enum(pullSuggestions)),
});
export type PullLine = z.infer<typeof pullLineSchema>;

export const pullListSchema = z.object({
  eventId: id,
  // false until planning (or a manual line) has created the list.
  exists: z.boolean(),
  scheduledAt: timestamp.nullable(),
  scheduledDate: localDate.nullable(),
  scheduledTime: time.nullable(),
  pullerId: id.nullable(),
  pullerName: z.string().nullable(),
  // The date, time or puller is missing (cleared by FLOW-134 AC3).
  missingSchedule: z.boolean(),
  tbdCount: z.number().int(),
  generatedAt: timestamp.nullable(),
  groups: z.array(
    z.object({
      group: z.string(),
      label: z.string(),
      // FLOW-440: added for this event (renamable, deletable).
      custom: z.boolean(),
      // Left off the card (behind "Show hidden"), its print view and the BEO.
      hidden: z.boolean(),
      lines: z.array(pullLineSchema),
    }),
  ),
  layout: pullGroupLayoutSchema,
  // What the viewer may do (FLOW-479). manage: the Admin's tools (groups,
  // schedule, regenerate, line details, quantity and notes). add and check:
  // anyone who can see the event.
  can: z.object({ manage: z.boolean(), add: z.boolean(), check: z.boolean() }),
});
export type PullList = z.infer<typeof pullListSchema>;

// What generation produces and regeneration compares (worker/records/events/pull-list.ts).
export type PullLineValue = {
  group: string;
  itemId: string | null;
  name: string;
  sectionId: string | null;
  quantity: number | null;
  notes: string;
  setupDay: boolean;
};
export const samePullValue = (a: PullLineValue, b: PullLineValue) =>
  a.group === b.group &&
  a.itemId === b.itemId &&
  a.sectionId === b.sectionId &&
  a.quantity === b.quantity &&
  a.notes === b.notes &&
  a.setupDay === b.setupDay;
// FLOW-478: the card's check. A line at Pulled or further along shows checked;
// checking sets it to Pulled and unchecking back to To pull (Q11 = A).
export const isPullLineChecked = (status: PullStatus) => status !== "to_pull";
export const toggledPullStatus = (status: PullStatus): PullStatus =>
  isPullLineChecked(status) ? "to_pull" : "pulled";

// FLOW-478: the card's search. Matches a line's item name or notes, case-
// insensitive; a group with no match drops out while searching.
export function searchPullGroups<G extends { lines: { name: string; notes: string }[] }>(
  groups: G[],
  query: string,
): G[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return groups;
  return groups
    .map((group) => ({
      ...group,
      lines: group.lines.filter((line) =>
        line.name.toLowerCase().includes(needle) || line.notes.toLowerCase().includes(needle)),
    }))
    .filter((group) => group.lines.length > 0);
}

// FLOW-478: the add row's item suggestions: names containing what was typed,
// those starting with it first, then by name.
export function pullItemSuggestions<I extends { name: string }>(items: I[], query: string, limit = 8): I[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return items
    .filter((item) => item.name.toLowerCase().includes(needle))
    .sort((a, b) =>
      Number(!a.name.toLowerCase().startsWith(needle)) - Number(!b.name.toLowerCase().startsWith(needle)) ||
      a.name.localeCompare(b.name))
    .slice(0, limit);
}

export const pullValueLabel = (value: PullLineValue) => value.name;
export const pullValueSummary = (value: PullLineValue) =>
  `${value.quantity === null ? "TBD" : value.quantity} × ${value.name}${value.notes ? ` (${value.notes})` : ""}`;

import { z } from "zod";
import { id, text, timestamp } from "./schema-primitives";

// Drink packages (FLOW-484) and an event's Drinks card (FLOW-487).
//
// A package ("Premium Open Bar") is named for the client and lists Bar
// Inventory items. Each line has a primary item, backups in order (what stands
// in when the primary is out of stock) and an amount: a fixed number, so many
// per guest, or 1 per N guests. Amounts are in the item's stock unit and round
// up to whole units. An event picks packages; its Drinks card works out each
// item's quantity from the guest count, takes a primary's shortfall from its
// backups in order, and lets the event change a quantity, remove an item or add
// one just for itself without touching the package in Settings.

export const drinkAmountTypes = ["fixed", "per_guest", "per_guests"] as const;
export const drinkAmountTypeSchema = z.enum(drinkAmountTypes);
export type DrinkAmountType = z.infer<typeof drinkAmountTypeSchema>;
export const drinkAmountLabels: Record<DrinkAmountType, string> = {
  fixed: "Fixed",
  per_guest: "Per guest",
  per_guests: "1 per N guests",
};

export const drinkAmountSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("fixed"), value: z.number().finite().min(0, "Enter 0 or more.").max(100_000) }),
  z.object({ type: z.literal("per_guest"), value: z.number().finite().positive("Enter more than 0.").max(1_000) }),
  // 1 per `value` guests (e.g. 1 per 20 guests).
  z.object({ type: z.literal("per_guests"), value: z.number().int("Enter whole guests.").min(1, "Enter 1 or more guests.").max(10_000) }),
]);
export type DrinkAmount = z.infer<typeof drinkAmountSchema>;

// What a line's amount comes to for a guest count, rounded up to whole units.
export function drinkQuantity(amount: DrinkAmount, guests: number): number {
  const raw =
    amount.type === "fixed" ? amount.value : amount.type === "per_guest" ? amount.value * guests : guests / amount.value;
  // Round off floating dust (0.1 * 30 = 3.0000000000000004) before rounding up.
  return Math.max(0, Math.ceil(Math.round(raw * 1_000_000) / 1_000_000));
}

export function drinkAmountText(amount: DrinkAmount): string {
  if (amount.type === "fixed") return `${amount.value} fixed`;
  if (amount.type === "per_guest") return `${amount.value} per guest`;
  return `1 per ${amount.value} guests`;
}

// --- Packages (FLOW-484) ----------------------------------------------------------

export const MAX_BACKUPS = 5;
export const drinkLineInputSchema = z.object({
  itemId: id,
  backups: z.array(id).max(MAX_BACKUPS, `A line has at most ${MAX_BACKUPS} backups.`).default([]),
  amount: drinkAmountSchema,
});
export type DrinkLineInput = z.input<typeof drinkLineInputSchema>;
// A package's lines as stored (drink_packages.lines).
export type DrinkPackageLines = z.output<typeof drinkLineInputSchema>[];

export const MAX_PACKAGE_LINES = 60;
export const drinkPackageInputSchema = z
  .object({
    name: text(120).min(1, "Name the package."),
    clientDescription: text(2000).default(""),
    // Whole cents, or none.
    pricePerGuestCents: z.number().int().min(0).max(100_000_00).nullable().default(null),
    lines: z.array(drinkLineInputSchema).max(MAX_PACKAGE_LINES).default([]),
  })
  .strict()
  .superRefine((input, ctx) => {
    const seen = new Set<string>();
    input.lines.forEach((line, index) => {
      if (line.backups.includes(line.itemId))
        ctx.addIssue({ code: "custom", path: ["lines", index, "backups"], message: "A backup can't be the line's own item." });
      if (new Set(line.backups).size !== line.backups.length)
        ctx.addIssue({ code: "custom", path: ["lines", index, "backups"], message: "List each backup once." });
      if (seen.has(line.itemId))
        ctx.addIssue({ code: "custom", path: ["lines", index, "itemId"], message: "An item appears once per package." });
      seen.add(line.itemId);
    });
  });
export type DrinkPackageInput = z.input<typeof drinkPackageInputSchema>;

export const drinkPackageLineSchema = z.object({
  itemId: id,
  itemName: z.string(),
  unit: z.string(),
  // Archived in Bar Inventory: the line shows a warning (FLOW-484 AC5).
  archived: z.boolean(),
  backups: z.array(z.object({ itemId: id, itemName: z.string(), archived: z.boolean() })),
  amount: drinkAmountSchema,
});
export type DrinkPackageLine = z.infer<typeof drinkPackageLineSchema>;

export const drinkPackageSchema = z.object({
  id,
  name: z.string(),
  clientDescription: z.string(),
  pricePerGuestCents: z.number().int().nullable(),
  lines: z.array(drinkPackageLineSchema),
  archived: z.boolean(),
  // A line names an item archived in Bar Inventory.
  warnings: z.number().int(),
  updatedAt: timestamp,
});
export type DrinkPackage = z.infer<typeof drinkPackageSchema>;

// --- An event's drinks (FLOW-487) --------------------------------------------------

// The quantity an item takes when it was changed by hand on this event.
const handQuantity = z.number().finite().min(0).max(1_000_000);
export const eventDrinkPackageInputSchema = z.object({
  packageId: id,
  // Item id -> quantity changed by hand on this event (kept when the guest
  // count changes, FLOW-487 Q1).
  quantities: z.record(id, handQuantity).default({}),
  // Package items taken off this event.
  removed: z.array(id).max(MAX_PACKAGE_LINES).default([]),
});
export const eventDrinkExtraSchema = z.object({ itemId: id, quantity: handQuantity });
export const eventDrinksInputSchema = z
  .object({
    packages: z.array(eventDrinkPackageInputSchema).max(20).default([]),
    // Items added just for this event.
    extras: z.array(eventDrinkExtraSchema).max(100).default([]),
  })
  .strict()
  .refine((input) => new Set(input.packages.map((p) => p.packageId)).size === input.packages.length, "Add each package once.")
  .refine((input) => new Set(input.extras.map((e) => e.itemId)).size === input.extras.length, "Add each item once.");
export type EventDrinksInput = z.input<typeof eventDrinksInputSchema>;
export type EventDrinksValue = z.output<typeof eventDrinksInputSchema>;

// A primary's quantity split across what each item can cover, in order: the
// primary first, then backup 1, backup 2… What none can cover is the shortfall.
// `available` is each item's projected stock for the event, null when unknown
// (taken as enough).
export function splitAcrossBackups(quantity: number, available: (number | null)[]): { parts: number[]; shortfall: number } {
  const parts = available.map(() => 0);
  let left = quantity;
  for (let index = 0; index < available.length && left > 0; index += 1) {
    const can = available[index];
    const take = can === null ? left : Math.max(0, Math.min(left, Math.floor(can)));
    parts[index] = take;
    left -= take;
  }
  return { parts, shortfall: left };
}

export const eventDrinkRowSchema = z.object({
  // The item this row takes from.
  itemId: id,
  itemName: z.string(),
  unit: z.string(),
  quantity: z.number(),
  // The item's projected stock for the event date; null when unknown.
  stock: z.number().nullable(),
  // "Backup N for <primary>" rows: N, else null.
  backupNumber: z.number().int().nullable(),
  primaryName: z.string().nullable(),
  // The package line's item (the primary) this row belongs to.
  lineItemId: id,
  // On the primary's row: changed by hand on this event.
  handChanged: z.boolean(),
  // On the primary's row: what the line needs in all, and what nobody covers.
  needed: z.number(),
  shortfall: z.number(),
});
export type EventDrinkRow = z.infer<typeof eventDrinkRowSchema>;

export const eventDrinksSchema = z.object({
  eventId: id,
  // Servings when set, else guests (as the pull list counts).
  guests: z.number().int(),
  packages: z.array(
    z.object({
      packageId: id,
      name: z.string(),
      archived: z.boolean(),
      rows: z.array(eventDrinkRowSchema),
      removed: z.array(z.object({ itemId: id, itemName: z.string() })),
    }),
  ),
  extras: z.array(z.object({ itemId: id, itemName: z.string(), unit: z.string(), quantity: z.number(), stock: z.number().nullable() })),
  // What the event saved, to send back with a change.
  value: z.object({
    packages: z.array(z.object({ packageId: id, quantities: z.record(id, z.number()), removed: z.array(id) })),
    extras: z.array(z.object({ itemId: id, quantity: z.number() })),
  }),
  canEdit: z.boolean(),
});
export type EventDrinks = z.infer<typeof eventDrinksSchema>;

export type DrinkLineNeed = { itemId: string; quantity: number; handChanged: boolean };
// The quantity each of a package's lines needs on this event: the hand-changed
// quantity, else the amount rule for the guests. Removed items are left out.
export function packageNeeds(
  lines: readonly { itemId: string; amount: DrinkAmount }[],
  saved: { quantities: Record<string, number>; removed: readonly string[] },
  guests: number,
): DrinkLineNeed[] {
  return lines
    .filter((line) => !saved.removed.includes(line.itemId))
    .map((line) => {
      const hand = saved.quantities[line.itemId];
      return hand === undefined
        ? { itemId: line.itemId, quantity: drinkQuantity(line.amount, guests), handChanged: false }
        : { itemId: line.itemId, quantity: hand, handChanged: true };
    });
}

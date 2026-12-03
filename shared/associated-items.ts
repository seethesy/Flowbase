import { z } from "zod";

export const associatedItemSchema = z.object({
  item: z.string().trim().min(1).max(200),
  subitem: z.string().trim().max(200).nullable(),
  quantity: z.number().finite().positive().max(100000),
  basis: z.enum(["event", "guest", "guests", "source_unit"]),
  perGuests: z.number().int().positive().max(100000).nullable(),
  countOnce: z.boolean(),
  buffer: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("default") }),
    z.object({ mode: z.literal("none") }),
    z.object({ mode: z.literal("custom"), percent: z.number().finite().min(0).max(1000) }),
  ]),
}).superRefine((row, ctx) => {
  if ((row.basis === "guests") !== (row.perGuests !== null))
    ctx.addIssue({ code: "custom", path: ["perGuests"], message: "Set the guest interval only for per X guests." });
});

export const associatedItemsInputSchema = z.array(associatedItemSchema).max(100)
  .refine((rows) => new Set(rows.map((row) => row.item.toLocaleLowerCase())).size === rows.length, "Each Item can appear only once.");
export type AssociatedItem = z.infer<typeof associatedItemSchema>;

export const masterItemLookupSchema = z.array(z.object({
  item: z.string(),
  hasSubitems: z.boolean(),
  subitems: z.array(z.string()),
}));
export const associatedItemViewSchema = associatedItemSchema.extend({ archived: z.boolean() });

export function associatedQuantity(row: AssociatedItem, context: { guests: number; sourceUnits: number; defaultBufferPercent: number }) {
  const raw = row.basis === "event" ? row.quantity
    : row.basis === "guest" ? row.quantity * context.guests
      : row.basis === "guests" ? row.quantity * context.guests / row.perGuests!
        : row.quantity * context.sourceUnits;
  const percent = row.buffer.mode === "custom" ? row.buffer.percent
    : row.buffer.mode === "none" ? 0 : context.defaultBufferPercent;
  return Math.ceil(raw * (1 + percent / 100));
}

export function combineAssociatedQuantities(rows: { item: string; quantity: number; countOnce: boolean }[]) {
  const totals = new Map<string, { sum: number; once: number }>();
  for (const row of rows) {
    const key = row.item.toLocaleLowerCase();
    const current = totals.get(key) ?? { sum: 0, once: 0 };
    if (row.countOnce) current.once = Math.max(current.once, row.quantity);
    else current.sum += row.quantity;
    totals.set(key, current);
  }
  return new Map([...totals].map(([key, value]) => [key, value.sum + value.once]));
}

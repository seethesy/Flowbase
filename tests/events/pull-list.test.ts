import { describe, expect, it } from "vitest";
import { pullLineInputSchema, pullLineUpdateSchema } from "../../shared/pull-list";

const itemId = "e0000000-0000-4000-8000-000000000378";

// FLOW-378: pull lines come from the current Inventory List; no free-text items.
describe("pull line input (FLOW-378)", () => {
  it("needs an inventory item", () => {
    expect(pullLineInputSchema.safeParse({ group: "decor", itemId }).success).toBe(true);
    expect(pullLineInputSchema.safeParse({ group: "decor" }).success).toBe(false);
    expect(pullLineInputSchema.safeParse({ group: "decor", itemId: null }).success).toBe(false);
  });

  it("no longer takes a free-text name", () => {
    expect(pullLineInputSchema.safeParse({ group: "decor", name: "Candles" }).success).toBe(false);
    const parsed = pullLineInputSchema.parse({ group: "decor", itemId, name: "Candles" });
    expect(parsed).not.toHaveProperty("name");
  });

  it("lets an older line take an item, but never clear it", () => {
    expect(pullLineUpdateSchema.safeParse({ itemId }).success).toBe(true);
    expect(pullLineUpdateSchema.safeParse({ itemId: null }).success).toBe(false);
    expect(pullLineUpdateSchema.safeParse({ name: "Candles" }).success).toBe(false);
  });
});

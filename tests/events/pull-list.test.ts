import { describe, expect, it } from "vitest";
import { pullLineInputSchema } from "../../shared/pull-list";

const itemId = "e0000000-0000-4000-8000-000000000378";

// FLOW-378: a pull line is an Inventory List item or a free-text name.
describe("pull line input (FLOW-378)", () => {
  it("takes an inventory item", () => {
    expect(pullLineInputSchema.safeParse({ group: "decor", itemId }).success).toBe(true);
  });

  it("still takes a free-text name for something not in the list", () => {
    expect(pullLineInputSchema.parse({ group: "decor", name: "Candles" })).toMatchObject({ itemId: null, name: "Candles" });
  });

  it("needs one or the other", () => {
    expect(pullLineInputSchema.safeParse({ group: "decor" }).success).toBe(false);
    expect(pullLineInputSchema.safeParse({ group: "decor", itemId: null, name: "  " }).success).toBe(false);
  });
});

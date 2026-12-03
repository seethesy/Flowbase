import { describe, expect, it } from "vitest";
import { associatedItemsInputSchema, associatedQuantity, combineAssociatedQuantities, type AssociatedItem } from "../../shared/associated-items";

const row = (overrides: Partial<AssociatedItem> = {}): AssociatedItem => ({
  item: "Heat Lamp", subitem: null, quantity: 1, basis: "event", perGuests: null,
  countOnce: false, buffer: { mode: "default" }, ...overrides,
});

describe("associated items", () => {
  it("rejects the same Item twice regardless of casing", () => {
    expect(associatedItemsInputSchema.safeParse([row(), row({ item: "heat lamp" })]).success).toBe(false);
  });

  it("rounds formulas and applies default, none and custom buffers", () => {
    const context = { guests: 125, sourceUnits: 3, defaultBufferPercent: 20 };
    expect(associatedQuantity(row(), context)).toBe(2);
    expect(associatedQuantity(row({ quantity: 2, basis: "guests", perGuests: 50, buffer: { mode: "none" } }), context)).toBe(5);
    expect(associatedQuantity(row({ quantity: 5, basis: "source_unit", buffer: { mode: "custom", percent: 20 } }), context)).toBe(18);
    expect(associatedQuantity(row({ quantity: 0.5, basis: "guest" }), context)).toBe(75);
  });

  it("takes the largest count-once quantity and adds ordinary quantities", () => {
    expect(combineAssociatedQuantities([
      { item: "Heat Lamp", quantity: 2, countOnce: true },
      { item: "heat lamp", quantity: 5, countOnce: true },
      { item: "Heat Lamp", quantity: 3, countOnce: false },
    ]).get("heat lamp")).toBe(8);
  });
});

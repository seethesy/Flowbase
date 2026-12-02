import { describe, expect, it } from "vitest";
import { emptyPullGroupLayout, orderedPullGroups, pullGroupLayoutSchema, pullLineInputSchema } from "../../shared/pull-list";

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

// FLOW-440: group order, hidden groups and custom groups.
describe("orderedPullGroups (FLOW-440)", () => {
  const linens = "a0000000-0000-4000-8000-000000000440";
  it("lists the built-in groups in default order with no layout", () => {
    expect(orderedPullGroups(emptyPullGroupLayout).map((g) => g.key)).toEqual(["kitchen_equipment", "decor", "supplies"]);
  });

  it("follows the saved order, appends groups it doesn't name, ignores unknown keys and flags hidden ones", () => {
    const groups = orderedPullGroups({
      order: ["supplies", "gone", linens],
      hidden: ["decor"],
      custom: [{ id: linens, name: "Linens" }],
    });
    expect(groups.map((g) => [g.label, g.custom, g.hidden])).toEqual([
      ["Supplies", false, false],
      ["Linens", true, false],
      ["Kitchen equipment", false, false],
      ["Decor", false, true],
    ]);
  });

  it("takes a custom group id as a line's group and refuses a blank group name", () => {
    expect(pullLineInputSchema.safeParse({ group: linens, name: "Napkins" }).success).toBe(true);
    expect(pullGroupLayoutSchema.safeParse({ custom: [{ id: linens, name: "  " }] }).success).toBe(false);
  });
});

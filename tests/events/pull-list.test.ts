import { describe, expect, it } from "vitest";
import {
  emptyPullGroupLayout,
  isPullLineChecked,
  orderedPullGroups,
  pullGroupLayoutSchema,
  pullItemSuggestions,
  pullLineInputSchema,
  searchPullGroups,
  toggledPullStatus,
} from "../../shared/pull-list";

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

// FLOW-478: the card's search, check and add-row suggestions.
describe("pull list card (FLOW-478)", () => {
  const groups = [
    { group: "kitchen_equipment", lines: [{ name: "Chafing dish", notes: "" }, { name: "Sheet pan", notes: "for the chafer" }] },
    { group: "decor", lines: [{ name: "Vase", notes: "" }] },
    { group: "supplies", lines: [] },
  ];

  it("filters lines by item name or notes, case-insensitive, and drops groups with no match", () => {
    expect(searchPullGroups(groups, "CHAF")).toEqual([
      { group: "kitchen_equipment", lines: [{ name: "Chafing dish", notes: "" }, { name: "Sheet pan", notes: "for the chafer" }] },
    ]);
    expect(searchPullGroups(groups, "vase").map((g) => g.group)).toEqual(["decor"]);
    expect(searchPullGroups(groups, "balloon")).toEqual([]);
  });

  it("shows every group, empty ones too, when the search is cleared", () => {
    expect(searchPullGroups(groups, "")).toBe(groups);
    expect(searchPullGroups(groups, "   ")).toBe(groups);
  });

  it("checks a line to Pulled and unchecks it to To pull; Loaded and Returned show checked (Q11 = A)", () => {
    expect(isPullLineChecked("to_pull")).toBe(false);
    expect(["pulled", "loaded", "returned"].every((s) => isPullLineChecked(s as never))).toBe(true);
    expect(toggledPullStatus("to_pull")).toBe("pulled");
    expect(toggledPullStatus("pulled")).toBe("to_pull");
    expect(toggledPullStatus("loaded")).toBe("to_pull");
    expect(toggledPullStatus("returned")).toBe("to_pull");
  });

  it("suggests items containing the typed text, those starting with it first", () => {
    const items = [{ name: "Gold chafer" }, { name: "Chafing dish" }, { name: "Chair" }, { name: "Vase" }];
    expect(pullItemSuggestions(items, "chaf").map((i) => i.name)).toEqual(["Chafing dish", "Gold chafer"]);
    expect(pullItemSuggestions(items, "")).toEqual([]);
    expect(pullItemSuggestions(items, "a", 2)).toHaveLength(2);
  });
});

import { describe, expect, it } from "vitest";
import {
  isPullLineChecked,
  pullItemSuggestions,
  pullLineInputSchema,
  pullListCards,
  pullListSources,
  pullPullersInputSchema,
  searchPullLines,
  toggledPullStatus,
} from "../../shared/pull-list";

const itemId = "e0000000-0000-4000-8000-000000000378";

// FLOW-378: a pull line is an Inventory List item or a free-text name.
describe("pull line input (FLOW-378)", () => {
  it("takes an inventory item", () => {
    expect(pullLineInputSchema.safeParse({ list: "misc", itemId }).success).toBe(true);
  });

  it("still takes a free-text name for something not in the list", () => {
    expect(pullLineInputSchema.parse({ list: "misc", name: "Candles" })).toMatchObject({ itemId: null, name: "Candles" });
  });

  it("needs one or the other", () => {
    expect(pullLineInputSchema.safeParse({ list: "misc" }).success).toBe(false);
    expect(pullLineInputSchema.safeParse({ list: "misc", itemId: null, name: "  " }).success).toBe(false);
  });
});

// FLOW-489: three lists, each its own card, with pullers per list.
describe("pull lists (FLOW-489)", () => {
  it("takes a line only on Rental, Bar or Misc", () => {
    expect(pullLineInputSchema.safeParse({ list: "bar", name: "Ice bin" }).success).toBe(true);
    expect(pullLineInputSchema.safeParse({ list: "decor", name: "Ice bin" }).success).toBe(false);
  });

  it("names each list's card and where its items come from", () => {
    expect(pullListCards).toEqual({ rental: "rental-pull-list", bar: "bar-pull-list", misc: "misc-pull-list" });
    expect(pullListSources).toEqual({ rental: ["master"], bar: ["bar", "master"], misc: ["master"] });
  });

  it("takes each puller once", () => {
    const user = "a0000000-0000-4000-8000-000000000489";
    expect(pullPullersInputSchema.safeParse({ list: "misc", userIds: [user] }).success).toBe(true);
    expect(pullPullersInputSchema.safeParse({ list: "misc", userIds: [user, user] }).success).toBe(false);
    expect(pullPullersInputSchema.safeParse({ list: "misc", userIds: [] }).success).toBe(true);
  });
});

// FLOW-478: the card's search, check and add-row suggestions.
describe("pull list card (FLOW-478)", () => {
  const lines = [{ name: "Chafing dish", notes: "" }, { name: "Sheet pan", notes: "for the chafer" }, { name: "Vase", notes: "" }];

  it("filters lines by item name or notes, case-insensitive", () => {
    expect(searchPullLines(lines, "CHAF").map((l) => l.name)).toEqual(["Chafing dish", "Sheet pan"]);
    expect(searchPullLines(lines, "vase").map((l) => l.name)).toEqual(["Vase"]);
    expect(searchPullLines(lines, "balloon")).toEqual([]);
  });

  it("shows every line when the search is cleared", () => {
    expect(searchPullLines(lines, "")).toBe(lines);
    expect(searchPullLines(lines, "   ")).toBe(lines);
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

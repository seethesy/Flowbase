import { describe, expect, it } from "vitest";
import { emptyLayout, type LayoutBlock, type LayoutDoc } from "../../shared/layout";
import { liveEditRenames, renameLayoutDoc } from "../../shared/live-edit-renames";
import { blockShown, newRow, withCodeBlocks } from "../../shared/page-grid";
import manifest from "../../shared/generated/live-edit-keys.json";

// FLOW-429: the Event page's Details block is three blocks: Event details,
// Notes and the Communication log. A layout saved before keeps Event details
// where Details was; the other two get their own rows next to it.
const builtin = (id: string, y: number): LayoutBlock => ({ kind: "builtin", id, x: 0, y, w: 1, h: 1 }) as LayoutBlock;
const saved: LayoutDoc = {
  ...emptyLayout(),
  grid: { rows: [3000, 5000, 2000].map((height) => newRow([10000], height)) },
  blocks: [builtin("lead-contact", 0), builtin("details", 1), builtin("client", 2)],
};
// The page's code blocks, in its order (event-detail.tsx).
const code = ["lead-contact", "event-details", "event-notes", "communication-log", "client"].map((id) => ({ id, h: 12 }));

describe("the Event page's Details cards (FLOW-429)", () => {
  it("renames the saved Details block to Event details", () => {
    expect(liveEditRenames.blocks["events.detail/details"]).toBe("event-details");
  });

  it("shows all three cards on a layout saved before, Event details where Details was (AC2)", () => {
    const merged = withCodeBlocks(renameLayoutDoc("events.detail", saved), code);
    const at = (id: string) => merged.blocks.find((block) => block.id === id);
    expect(at("details")).toBeUndefined();
    expect(at("event-details")).toMatchObject({ x: 0, y: 1 });
    for (const id of ["event-notes", "communication-log"]) expect(at(id) && blockShown(at(id)!)).toBe(true);
    // Each its own place, between Event details and Client, in code order.
    const order = [...merged.blocks].sort((a, b) => a.y - b.y).map((block) => block.id);
    expect(order).toEqual(["lead-contact", "event-details", "event-notes", "communication-log", "client"]);
  });

  it("lists each card as its own block and no block named details (AC4)", () => {
    const blocks = (manifest.layout as Record<string, { blocks: string[] }>)["events.detail"].blocks;
    expect(blocks).toEqual(expect.arrayContaining(["event-details", "event-notes", "communication-log"]));
    expect(blocks).not.toContain("details");
  });
});

// FLOW-452: the Inventory block is four blocks, Equipment holds where
// Inventory was and the other three below it.
describe("the Event page's Inventory cards (FLOW-452)", () => {
  const cards = ["equipment-holds", "rental-requests", "consumable-needs", "bar-plan"];
  const before: LayoutDoc = {
    ...emptyLayout(),
    grid: { rows: [3000, 5000, 2000].map((height) => newRow([10000], height)) },
    blocks: [builtin("kitchen-menu", 0), builtin("inventory", 1), builtin("tasks", 2)],
  };
  const pageCode = ["kitchen-menu", ...cards, "tasks"].map((id) => ({ id, h: 12 }));

  it("renames the saved Inventory block to Equipment holds", () => {
    expect(liveEditRenames.blocks["events.detail/inventory"]).toBe("equipment-holds");
  });

  it("shows all four cards on a layout saved before, Equipment holds where Inventory was (AC2)", () => {
    const merged = withCodeBlocks(renameLayoutDoc("events.detail", before), pageCode);
    const at = (id: string) => merged.blocks.find((block) => block.id === id);
    expect(at("inventory")).toBeUndefined();
    expect(at("equipment-holds")).toMatchObject({ x: 0, y: 1 });
    for (const id of cards) expect(at(id) && blockShown(at(id)!)).toBe(true);
    const order = [...merged.blocks].sort((a, b) => a.y - b.y).map((block) => block.id);
    expect(order).toEqual(["kitchen-menu", ...cards, "tasks"]);
  });

  it("lists each card as its own block and no block named inventory (AC1)", () => {
    const blocks = (manifest.layout as Record<string, { blocks: string[] }>)["events.detail"].blocks;
    expect(blocks).toEqual(expect.arrayContaining(cards));
    expect(blocks).not.toContain("inventory");
  });
});

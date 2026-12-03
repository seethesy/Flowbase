import { describe, expect, it } from "vitest";
import { emptyLayout, layoutDocSaveSchema, layoutDocSchema, layoutProblems, savedLayoutSchema, type LayoutBlock, type LayoutDoc, type LayoutDocV1, type LayoutDocV4 } from "../../shared/layout";
import { renameLayoutDoc } from "../../shared/live-edit-renames";
import {
  apportion,
  asLatest,
  boxRowsToPx,
  codeDefaultGrid,
  codeRow,
  convertV1,
  convertV2,
  gridProblems,
  lineFolded,
  MAX_ROW,
  MIN_ROW,
  MIN_SHARE,
  newRow,
  NEW_ROW,
  SHARE_TOTAL,
  viewGrid,
  withCodeBlocks,
  type GridResult,
  type GridRow,
} from "../../shared/page-grid";
import {
  addBlock,
  addColumn,
  addRow,
  allSlots,
  columnEdge,
  dragDivider,
  dragLineDivider,
  emptySlots,
  insertShare,
  mergeCells,
  moveBlock,
  placementOf,
  removeColumn,
  removeRow,
  removeShare,
  resizeLine,
  resizeRow,
  restoreBlock,
  rowPixels,
  setColumnShare,
  setLineHeight,
  setShare,
  splitIntoStack,
  trackPixels,
  unmergeRegion,
  unstack,
} from "../../shared/page-grid-edit";

// The page grid model, version 5 (FLOW-454): each row has its own height (%
// of the screen height, FLOW-357) and its own columns; cells split into
// stacks instead of merging across rows. Track math, editing operations,
// conversion of saved layouts, the schema's invariants and view-mode pruning.

const builtin = (id: string, x: number, y: number, w = 1, h = 1, extra: Partial<LayoutBlock> = {}): LayoutBlock =>
  ({ kind: "builtin", id, x, y, w, h, ...extra }) as LayoutBlock;
const row = (cols: number[], height: number, extra: Partial<GridRow> = {}): GridRow => ({ ...newRow(cols, height), ...extra });
// Every row with the same columns.
const grid = (cols: number[], heights: number[], blocks: LayoutBlock[]): LayoutDoc => ({
  ...emptyLayout(),
  grid: { rows: heights.map((height) => row(cols, height)) },
  blocks,
});
const rowsDoc = (rows: GridRow[], blocks: LayoutBlock[]): LayoutDoc => ({ ...emptyLayout(), grid: { rows }, blocks });
const ok = <D,>(result: GridResult<D>) => {
  if (!result.ok) throw new Error(`Refused: ${result.reason}`);
  return result;
};
const total = (shares: number[]) => shares.reduce((a, b) => a + b, 0);
const v4 = (cols: number[], rows: number[], blocks: LayoutBlock[], regions: { x: number; y: number; w: number; h: number }[] = []): LayoutDocV4 =>
  ({ version: 4, grid: { cols, rows, regions }, blocks, tables: {}, fieldBoxes: {} }) as LayoutDocV4;

describe("row math (FLOW-357)", () => {
  it("resizing a row changes only that row, to the 0.1% step, between 5% and 200% (AC1)", () => {
    expect(resizeRow([2000, 3000, 2500], 0, 3500)).toEqual([3500, 3000, 2500]);
    expect(resizeRow([2000, 3000], 1, 3333)).toEqual([2000, 3330]);
    expect(resizeRow([2000, 3000], 0, 100)).toEqual([MIN_ROW, 3000]);
    expect(resizeRow([2000, 3000], 0, 99999)).toEqual([MAX_ROW, 3000]);
  });

  it("an exact percentage changes only that row; under 5% or over 200% is refused with a reason (AC6)", () => {
    expect(setShare([2000, 3000, 2500], 1, 2500)).toEqual({ ok: true, shares: [2000, 2500, 2500] });
    expect(setShare([10000], 0, 4000)).toEqual({ ok: true, shares: [4000] });
    expect(setShare([2000, 3000], 0, 499)).toMatchObject({ ok: false, reason: "Row 1 can't be under 5% of the screen height." });
    expect(setShare([2000, 3000], 1, 20001)).toMatchObject({ ok: false, reason: "Row 2 can't be over 200% of the screen height." });
  });

  it("adding a row inserts a 20% row and removing one leaves the others alone", () => {
    expect(insertShare([5000, 5000], 1)).toEqual({ ok: true, shares: [5000, NEW_ROW, 5000] });
    expect(insertShare([3000], 0)).toEqual({ ok: true, shares: [NEW_ROW, 3000] });
    expect(removeShare([2000, 3000, 5000], 0)).toEqual({ ok: true, shares: [3000, 5000] });
    expect(removeShare([10000], 0)).toMatchObject({ ok: false });
  });

  it("rows need not total 100%", () => {
    const tall = grid([10000], [8000, 9000], [builtin("a", 0, 0), builtin("b", 0, 1)]);
    const short = grid([10000], [1000], [builtin("a", 0, 0)]);
    expect(gridProblems(tall)).toEqual([]);
    expect(gridProblems(short)).toEqual([]);
  });
});

describe("column math (AC3, unchanged by FLOW-357)", () => {
  it("dragging a divider changes only its two tracks and keeps their sum", () => {
    expect(dragDivider([3000, 7000], 0, 3500)).toEqual([3500, 6500]);
    expect(dragDivider([2000, 3000, 5000], 1, 4000)).toEqual([2000, 4000, 4000]);
    // Neither side goes under 1%.
    expect(dragDivider([3000, 7000], 0, -500)).toEqual([MIN_SHARE, 9900]);
    expect(dragDivider([3000, 7000], 0, 20000)).toEqual([9900, MIN_SHARE]);
  });

  it("an exact percentage rescales the other tracks proportionally", () => {
    expect(setShare([3333, 3333, 3334], 0, 3000, "cols")).toEqual({ ok: true, shares: [3000, 3500, 3500] });
    expect(setShare([2000, 2000, 6000], 2, 5000, "cols")).toEqual({ ok: true, shares: [2500, 2500, 5000] });
  });

  it("refuses a percentage that would push a track under 1%, with the reason", () => {
    expect(setShare([5000, 5000], 0, 50, "cols")).toMatchObject({ ok: false, reason: expect.stringMatching(/1%/) });
    expect(setShare([5000, 5000], 0, 9950, "cols")).toMatchObject({ ok: false });
    // The small track would scale under 1%.
    expect(setShare([150, 4850, 5000], 2, 9000, "cols")).toMatchObject({ ok: false, reason: expect.stringMatching(/Column 1/) });
    expect(setShare([10000], 0, 5000, "cols")).toMatchObject({ ok: false });
  });

  it("adding a track gives it 1/(n+1) and shrinks the others proportionally; removing gives its share back", () => {
    expect(insertShare([5000, 5000], 1, "cols")).toEqual({ ok: true, shares: [3334, 3333, 3333] });
    expect(insertShare([3000, 7000], 2, "cols")).toEqual({ ok: true, shares: [2000, 4667, 3333] });
    expect(removeShare([2000, 3000, 5000], 0, "cols")).toEqual({ ok: true, shares: [3750, 6250] });
    expect(removeShare([10000], 0, "cols")).toMatchObject({ ok: false });
  });

  it("splits by largest remainder, deterministically", () => {
    expect(apportion([3, 24], SHARE_TOTAL)).toEqual([1111, 8889]);
    expect(apportion([1, 1, 1], SHARE_TOTAL)).toEqual([3334, 3333, 3333]);
  });

  it("after 1000 random operations each axis totals exactly 10000 and every track is at least 1%", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let shares = [SHARE_TOTAL];
    for (let n = 0; n < 1000; n++) {
      const pick = Math.floor(random() * 4);
      const index = Math.floor(random() * shares.length);
      if (pick === 0) {
        const result = insertShare(shares, Math.floor(random() * (shares.length + 1)), "cols");
        if (result.ok) shares = result.shares;
      } else if (pick === 1 && shares.length > 1) {
        const result = removeShare(shares, index, "cols");
        if (result.ok) shares = result.shares;
      } else if (pick === 2 && index < shares.length - 1) {
        shares = dragDivider(shares, index, Math.floor(random() * SHARE_TOTAL));
      } else {
        const result = setShare(shares, index, Math.floor(random() * SHARE_TOTAL), "cols");
        if (result.ok) shares = result.shares;
      }
      expect(total(shares)).toBe(SHARE_TOTAL);
      expect(Math.min(...shares)).toBeGreaterThanOrEqual(MIN_SHARE);
    }
  });
});


describe("each row has its own columns (FLOW-454)", () => {
  // Row 1 = 40/30/30, Row 2 = 45/55 (AC1).
  const doc = rowsDoc([row([4000, 3000, 3000], 4000), row([4500, 5500], 5500)], [
    builtin("details", 0, 0), builtin("client", 1, 0), builtin("notes", 2, 0), builtin("tasks", 0, 1), builtin("files", 1, 1),
  ]);

  it("saves, reads back and validates two rows with different columns (AC1)", () => {
    expect(gridProblems(doc)).toEqual([]);
    const saved = layoutDocSaveSchema.parse(doc);
    expect(saved.grid.rows.map((r) => r.cols)).toEqual([[4000, 3000, 3000], [4500, 5500]]);
    const read = savedLayoutSchema.parse({ pageKey: "events.detail", updatedAt: "2026-12-02", updatedBy: null, layout: saved });
    expect(read?.layout).toEqual(saved);
  });

  it("dragging a divider in row 2 leaves row 1's columns alone (AC2)", () => {
    const next = dragLineDivider(doc, { y: 1 }, 0, 3000);
    expect(next.grid.rows[1].cols).toEqual([3000, 7000]);
    expect(next.grid.rows[0].cols).toEqual([4000, 3000, 3000]);
    const exact = ok(setColumnShare(doc, { y: 1 }, 1, 6000)).doc;
    expect(exact.grid.rows[1].cols).toEqual([4000, 6000]);
    expect(exact.grid.rows[0]).toEqual(doc.grid.rows[0]);
  });

  it("resizing row 1 from 40% to 50% of the screen leaves row 2's height alone; rows don't total 100% (AC3)", () => {
    const next = ok(setLineHeight(doc, { y: 0 }, 5000)).doc;
    expect(next.grid.rows.map((r) => r.height)).toEqual([5000, 5500]);
    expect(gridProblems(next)).toEqual([]);
    expect(resizeLine(doc, { y: 0 }, 99999).grid.rows.map((r) => r.height)).toEqual([MAX_ROW, 5500]);
    expect(setLineHeight(doc, { y: 0 }, 400)).toMatchObject({ ok: false, reason: "Row 1 can't be under 5% of the screen height." });
  });

  it("adds and removes a column in one row only, its blocks shifting with it", () => {
    const added = ok(addColumn(doc, { y: 1 }, 1)).doc;
    expect(added.grid.rows[1].cols).toEqual([3000, 3333, 3667]);
    expect(added.grid.rows[0].cols).toEqual([4000, 3000, 3000]);
    expect(added.blocks.find((b) => b.id === "files")).toMatchObject({ x: 2, y: 1 });
    expect(removeColumn(doc, { y: 0 }, 1)).toMatchObject({ ok: false, reason: "Move client out of column 2 first." });
    const empty = ok(removeColumn(added, { y: 1 }, 1)).doc;
    expect(empty.grid.rows[1].cols).toHaveLength(2);
    expect(empty.blocks.find((b) => b.id === "files")).toMatchObject({ x: 1, y: 1 });
  });

  it("adds a row with its neighbour's columns at 20% of the screen; removes only an empty row", () => {
    const added = ok(addRow(doc, {}, 1)).doc;
    expect(added.grid.rows[1]).toEqual(row([4000, 3000, 3000], NEW_ROW));
    expect(added.blocks.find((b) => b.id === "tasks")).toMatchObject({ y: 2 });
    expect(removeRow(doc, {}, 1)).toMatchObject({ ok: false, reason: "Move tasks and files out of row 2 first." });
    expect(ok(removeRow(added, {}, 1)).doc).toEqual(doc);
  });

  it("moves and swaps blocks between rows with different columns", () => {
    const moved = ok(moveBlock(doc, "tasks", { y: 0, x: 2 }, (id) => id));
    expect(moved.outcome.message).toBe("Swap tasks with notes: tasks goes to row 1, column 3, notes to row 2, column 1.");
    expect(gridProblems(moved.doc)).toEqual([]);
  });

  it("merges and unmerges cells within a row only", () => {
    const loose = rowsDoc([row([4000, 3000, 3000], 4000), row([5000, 5000], 4000)], [builtin("a", 0, 0)]);
    const merged = ok(mergeCells(loose, { y: 0, x: 0, w: 2 })).doc;
    expect(merged.grid.rows[0].merges).toEqual([{ x: 0, w: 2 }]);
    expect(merged.blocks[0]).toMatchObject({ x: 0, w: 2 });
    expect(merged.grid.rows[1].merges).toEqual([]);
    const back = ok(unmergeRegion(merged, { y: 0, x: 1 })).doc;
    expect(back.grid.rows[0].merges).toEqual([]);
    expect(back.blocks[0]).toMatchObject({ x: 0, w: 1 });
    const crowded = rowsDoc([row([5000, 5000], 4000)], [builtin("a", 0, 0), builtin("b", 1, 0)]);
    expect(mergeCells(crowded, { y: 0, x: 0, w: 2 })).toMatchObject({ ok: false, reason: "Move a and b out first: a merged area holds one element." });
  });
});

describe("cell stacks (FLOW-454)", () => {
  // Event details tall on the left; Client and Notes stacked on the right.
  const base = rowsDoc([row([6000, 4000], 4000)], [builtin("details", 0, 0), builtin("client", 1, 0), builtin("notes", 0, 1)]);
  base.grid.rows.push(row([10000], 2000));

  it("splits a cell into a stack of two that hold two cards beside one tall card", () => {
    const split = ok(splitIntoStack(base, { y: 0, x: 1, w: 1 }, 2, (id) => id));
    expect(split.outcome.message).toBe("Split row 1, column 2 into a stack of 2 rows; client goes to its first row.");
    const stacked = split.doc;
    expect(stacked.grid.rows[0].stacks).toEqual([{ x: 1, w: 1, rows: [{ height: 2000, cols: [10000], merges: [] }, { height: 2000, cols: [10000], merges: [] }] }]);
    expect(stacked.blocks.find((b) => b.id === "client")).toMatchObject({ y: 0, at: 1, sub: 0, x: 0, w: 1 });
    const moved = ok(moveBlock(stacked, "notes", { y: 0, at: 1, sub: 1, x: 0 })).doc;
    expect(moved.blocks.find((b) => b.id === "notes")).toMatchObject({ y: 0, at: 1, sub: 1 });
    expect(gridProblems(moved)).toEqual([]);
    expect(allSlots(moved.grid).map((s) => `${s.y}.${s.at ?? "-"}.${s.sub ?? "-"}:${s.x}`)).toEqual(["0.-.-:0", "0.1.0:0", "0.1.1:0", "1.-.-:0"]);
    // Unstack needs one element at most.
    expect(unstack(moved, 0, 1)).toMatchObject({ ok: false, reason: "Move client and notes out first: a cell holds one element." });
    const one = ok(moveBlock(moved, "notes", { y: 1, x: 0 })).doc;
    const back = ok(unstack(one, 0, 1)).doc;
    expect(back.grid.rows[0].stacks).toEqual([]);
    expect(back.blocks.find((b) => b.id === "client")).toEqual(builtin("client", 1, 0));
  });

  it("gives a stack's sub-rows their own heights and columns, and refuses splitting a stack again", () => {
    const stacked = ok(splitIntoStack(base, { y: 0, x: 1, w: 1 })).doc;
    const sub = { y: 0, at: 1, sub: 1 };
    const tall = ok(setLineHeight(stacked, sub, 3000)).doc;
    expect(tall.grid.rows[0].stacks[0].rows.map((l) => l.height)).toEqual([2000, 3000]);
    expect(tall.grid.rows[0].height).toBe(4000);
    const cols = ok(addColumn(tall, sub, 1)).doc;
    expect(cols.grid.rows[0].stacks[0].rows[1].cols).toEqual([5000, 5000]);
    expect(cols.grid.rows[0].cols).toEqual([6000, 4000]);
    expect(splitIntoStack(cols, { ...sub, x: 0, w: 1 })).toMatchObject({ ok: false, reason: "A stack's cells can't be split again." });
    expect(splitIntoStack(cols, { y: 0, x: 1, w: 1 })).toMatchObject({ ok: false, reason: "That cell is already a stack." });
    const third = ok(addRow(cols, { y: 0, at: 1 }, 2)).doc;
    expect(third.grid.rows[0].stacks[0].rows).toHaveLength(3);
    expect(removeRow(stacked, { y: 0, at: 1 }, 1)).toMatchObject({ ok: false, reason: "A stack keeps at least two rows. Unstack it instead." });
    expect(ok(removeRow(third, { y: 0, at: 1 }, 2)).doc.grid.rows[0].stacks[0].rows).toHaveLength(2);
    // Adding a column left of the stack moves it and its contents along.
    const shifted = ok(addColumn(stacked, { y: 0 }, 0)).doc;
    expect(shifted.grid.rows[0].stacks[0]).toMatchObject({ x: 2, w: 1 });
    expect(shifted.blocks.find((b) => b.id === "client")).toMatchObject({ at: 2, sub: 0 });
    expect(gridProblems(shifted)).toEqual([]);
    expect(removeColumn(stacked, { y: 0 }, 1)).toMatchObject({ ok: false });
    expect(mergeCells(stacked, { y: 0, x: 0, w: 2 })).toMatchObject({ ok: false, reason: "A cell split into a stack can't be merged. Unstack it first." });
  });
});

describe("locked elements (FLOW-455 AC4)", () => {
  const doc = grid([5000, 5000], [4000], [builtin("a", 0, 0, 1, 1, { locked: true }), builtin("b", 1, 0)]);
  it("can't move, be swapped away, merged over or stacked until unlocked", () => {
    expect(moveBlock(doc, "a", { y: 0, x: 1 })).toMatchObject({ ok: false, reason: "a is locked. Unlock it first." });
    expect(moveBlock(doc, "b", { y: 0, x: 0 })).toMatchObject({ ok: false, reason: "a is locked. Unlock it first." });
    expect(splitIntoStack(doc, { y: 0, x: 0, w: 1 })).toMatchObject({ ok: false });
    const unlocked = { ...doc, blocks: doc.blocks.map((b) => ({ ...b, locked: undefined })) };
    expect(moveBlock(unlocked, "a", { y: 0, x: 1 }).ok).toBe(true);
  });
});

describe("adding and restoring blocks", () => {
  it("adds a block into an empty cell, or a new one-column row at the bottom", () => {
    const doc = grid([5000, 5000], [4000], [builtin("a", 0, 0)]);
    expect(emptySlots(doc)).toEqual([{ y: 0, x: 1, w: 1 }]);
    const into = ok(addBlock(doc, builtin("b", 0, 0), { y: 0, x: 1 })).doc;
    expect(into.blocks[1]).toEqual(builtin("b", 1, 0));
    const bottom = ok(addBlock(doc, builtin("c", 0, 0), "bottom")).doc;
    expect(bottom.grid.rows[1]).toEqual(row([10000], NEW_ROW));
    expect(bottom.blocks[1]).toEqual(builtin("c", 0, 1));
    expect(addBlock(into, builtin("d", 0, 0), { y: 0, x: 0 }, (id) => id)).toMatchObject({ ok: false, reason: "That cell holds a. Pick an empty one." });
  });

  it("restores to the last place when it's free, else asks for a place (FLOW-319 A3)", () => {
    const taken = grid([5000, 5000], [4000, 4000], [builtin("a", 0, 0), builtin("b", 1, 0), builtin("c", 0, 0, 1, 1, { hidden: true })]);
    expect(restoreBlock(taken, "c")).toMatchObject({ ok: false, needsPlace: true });
    expect(ok(restoreBlock(taken, "c", { y: 1, x: 1 })).doc.blocks[2]).toMatchObject({ x: 1, y: 1 });
    expect(ok(restoreBlock(taken, "c", "bottom")).doc.grid.rows).toHaveLength(3);
    const hidden = grid([10000], [10000], [builtin("h", 0, 0, 1, 1, { hidden: true })]);
    expect(ok(restoreBlock(hidden, "h")).doc.blocks[0]).not.toHaveProperty("hidden");
  });
});

describe("version 4 converts to version 5 (FLOW-454 AC4)", () => {
  it("gives every row the version 4 columns and keeps one-row merged areas", () => {
    const doc = asLatest(v4([5000, 5000], [3000, 4000], [builtin("a", 0, 0, 2, 1), builtin("b", 1, 1)], [{ x: 0, y: 0, w: 2, h: 1 }]));
    expect(doc.version).toBe(5);
    expect(doc.grid.rows).toEqual([row([5000, 5000], 3000, { merges: [{ x: 0, w: 2 }] }), row([5000, 5000], 4000)]);
    expect(doc.blocks).toEqual([builtin("a", 0, 0, 2), builtin("b", 1, 1)]);
    expect(gridProblems(doc)).toEqual([]);
  });

  it("turns a block merged across two rows into a stack beside it, keeping every block in place and order", () => {
    // Details spans rows 1–2 in column 1; Client and Notes sit in column 2.
    const doc = asLatest(v4([6000, 4000], [3000, 2500, 2000],
      [builtin("details", 0, 0, 1, 2), builtin("client", 1, 0), builtin("notes", 1, 1), builtin("files", 0, 2, 2, 1)],
      [{ x: 0, y: 0, w: 1, h: 2 }, { x: 0, y: 2, w: 2, h: 1 }]));
    expect(gridProblems(doc)).toEqual([]);
    expect(doc.grid.rows).toHaveLength(2);
    expect(doc.grid.rows[0]).toMatchObject({ height: 5500, cols: [6000, 4000], merges: [] });
    expect(doc.grid.rows[0].stacks).toEqual([{ x: 1, w: 1, rows: [{ height: 3000, cols: [10000], merges: [] }, { height: 2500, cols: [10000], merges: [] }] }]);
    expect(doc.blocks).toEqual([
      builtin("details", 0, 0),
      builtin("client", 0, 0, 1, 1, { at: 1, sub: 0 }),
      builtin("notes", 0, 0, 1, 1, { at: 1, sub: 1 }),
      builtin("files", 0, 1, 2),
    ]);
    // The first Save writes version 5.
    expect(layoutDocSaveSchema.parse(v4([6000, 4000], [3000, 2500], [builtin("details", 0, 0, 1, 2)], [{ x: 0, y: 0, w: 1, h: 2 }])).version).toBe(5);
  });

  it("keeps a run of several columns as a stack with their columns and merges", () => {
    const doc = asLatest(v4([2000, 4000, 4000], [2000, 2000],
      [builtin("tall", 0, 0, 1, 2), builtin("wide", 1, 0, 2, 1), builtin("left", 1, 1), builtin("right", 2, 1)],
      [{ x: 0, y: 0, w: 1, h: 2 }, { x: 1, y: 0, w: 2, h: 1 }]));
    expect(gridProblems(doc)).toEqual([]);
    expect(doc.grid.rows[0].cols).toEqual([2000, 8000]);
    expect(doc.grid.rows[0].stacks[0].rows).toEqual([
      { height: 2000, cols: [5000, 5000], merges: [{ x: 0, w: 2 }] },
      { height: 2000, cols: [5000, 5000], merges: [] },
    ]);
    expect(doc.blocks.map((b) => [b.id, b.at, b.sub, b.x, b.w])).toEqual([
      ["tall", undefined, undefined, 0, 1], ["wide", 1, 0, 0, 2], ["left", 1, 1, 0, 1], ["right", 1, 1, 1, 1],
    ]);
  });

  it("converts version 1 to 3 through version 4, idempotently, and FLOW-277 renames still apply", () => {
    const v1 = { version: 1 as const, blocks: [builtin("old-details", 0, 0, 12, 4), builtin("notes", 0, 4, 12, 4)], tables: {}, fieldBoxes: {} } as LayoutDocV1;
    const doc = asLatest(v1);
    expect(doc.version).toBe(5);
    expect(doc.grid.rows.map((r) => r.height)).toEqual([5000, 5000]);
    expect(asLatest(doc)).toBe(doc);
    const renames = { copy: {}, blocks: { "events.detail/old-details": "details" }, removed: { copy: [], blocks: [] } };
    expect(renameLayoutDoc("events.detail", doc, renames).blocks.map((b) => b.id)).toEqual(["details", "notes"]);
  });

  it("the client schema reads any version as a version 5 grid; PUT takes version 4 and 5 only", () => {
    const saved = savedLayoutSchema.parse({ pageKey: "inventory.bar", updatedAt: "2026-11-24", updatedBy: null,
      layout: { version: 1, blocks: [builtin("filters", 0, 0, 12, 3), builtin("list", 0, 3, 12, 24)], tables: {}, fieldBoxes: {} } });
    expect(saved?.layout.version).toBe(5);
    expect(saved?.layout.grid.rows.map((r) => r.height)).toEqual([1111, 8889]);
    expect(layoutDocSaveSchema.safeParse({ ...v4([10000], [5000], []), version: 3 }).success).toBe(false);
  });

  it("keeps hint places for hidden and deleted blocks and leaves removed ones", () => {
    const doc = asLatest(v4([5000, 5000], [3000, 3000],
      [builtin("tall", 0, 0, 1, 2), builtin("hint", 1, 1, 1, 1, { hidden: true }), builtin("gone", 1, 0, 1, 1, { removed: true })],
      [{ x: 0, y: 0, w: 1, h: 2 }]));
    expect(gridProblems(doc)).toEqual([]);
    expect(doc.blocks[1]).toMatchObject({ y: 0, at: 1, sub: 1, hidden: true });
    expect(placementOf(doc.blocks[2])).toBeNull();
  });
});

describe("version 1 to 3 conversion (unchanged)", () => {
  const v1 = (blocks: LayoutBlock[]) => ({ version: 1 as const, blocks, tables: {}, fieldBoxes: {} }) as LayoutDocV1;
  it("Inventory Bar: Filters 12×3 above List 12×24 becomes one column and rows of 11.11% and 88.89%", () => {
    const doc = convertV1(v1([builtin("filters", 0, 0, 12, 3), builtin("list", 0, 3, 12, 24)]));
    expect(doc.grid).toEqual({ cols: [10000], rows: [1111, 8889], regions: [] });
  });
  it("converts version 2 card boxes from 28px rows to pixels (FLOW-357 A2)", () => {
    const box = { id: "field-1", kind: "field" as const, field: "name", x: 0, y: 2, w: 6, h: 2 };
    expect(boxRowsToPx(box)).toEqual({ ...box, y: 72, h: 64 });
    const v2 = { version: 2 as const, grid: { cols: [10000], rows: [10000], regions: [] }, blocks: [], tables: {}, fieldBoxes: { "lead-facts": { boxes: [box] } } };
    expect(convertV2(v2).fieldBoxes["lead-facts"].boxes[0]).toMatchObject({ y: 72, h: 64 });
  });
});

describe("code default and new built-ins", () => {
  it("the code default is one row per built-in, one column, 2.5% of the screen height per unit of code height", () => {
    expect(codeDefaultGrid([{ id: "filters", h: 3 }, { id: "list", h: 24 }]).grid).toEqual({ rows: [row([10000], 750), row([10000], 6000)] });
    expect(codeRow(8)).toBe(NEW_ROW);
    expect(codeRow(1)).toBe(MIN_ROW);
  });

  it("adds a built-in new in code as a row above the next built-in in code order, or at the bottom", () => {
    const doc = rowsDoc([row([5000, 5000], 3000)], [builtin("a", 0, 0), builtin("c", 1, 0)]);
    const next = withCodeBlocks(doc, [{ id: "b", h: 4 }, { id: "c", h: 8 }, { id: "d", h: 8 }]);
    expect(next.grid.rows.map((r) => [r.height, r.cols])).toEqual([[1000, [10000]], [3000, [5000, 5000]], [2000, [10000]]]);
    expect(next.blocks.map((b) => [b.id, b.y])).toEqual([["a", 1], ["c", 1], ["b", 0], ["d", 2]]);
    expect(gridProblems(next)).toEqual([]);
  });

  it("a built-in the code dropped leaves its cell empty when the code's ids are known", () => {
    const doc = grid([10000], [5000, 5000], [builtin("a", 0, 0), builtin("dropped", 0, 1)]);
    const merged = withCodeBlocks(doc, [{ id: "a", h: 8 }], ["a"]);
    expect(merged.blocks.map((b) => b.id)).toEqual(["a"]);
    expect(merged.grid.rows).toHaveLength(2);
  });
});

describe("schema and server invariants", () => {
  const doc = grid([5000, 5000], [10000], [builtin("notes", 0, 0)]);
  const paths = (value: LayoutDoc) => layoutProblems("leads.detail", value).map((problem) => problem.path);
  const withRow = (change: Partial<GridRow>): LayoutDoc => ({ ...doc, grid: { rows: [{ ...doc.grid.rows[0], ...change }] } });

  it("accepts a valid grid", () => {
    expect(paths(doc)).toEqual([]);
    expect(layoutDocSchema.safeParse(doc).success).toBe(true);
  });

  it("names the path of each broken invariant, on the server and in the client schema", () => {
    const stack = { x: 1, w: 1, rows: [{ height: 2000, cols: [10000], merges: [] }, { height: 2000, cols: [10000], merges: [] }] };
    const cases: [LayoutDoc, string][] = [
      [withRow({ cols: [5000, 4999] }), "grid.rows.0.cols"],
      [withRow({ cols: [9901, 99] }), "grid.rows.0.cols.1"],
      [withRow({ cols: [...Array(12).fill(769), 772] }), "grid.rows.0.cols"],
      [{ ...doc, grid: { rows: Array.from({ length: 41 }, () => row([10000], 600)) } }, "grid.rows"],
      [withRow({ height: 499 }), "grid.rows.0.height"],
      [withRow({ height: 20001 }), "grid.rows.0.height"],
      [{ ...withRow({ merges: [{ x: 0, w: 2 }, { x: 1, w: 1 }] }), blocks: [] }, "grid.rows.0.merges.1"],
      [{ ...doc, blocks: [builtin("notes", 0, 0), builtin("event-notes", 0, 0)] }, "blocks.1"],
      [{ ...withRow({ merges: [{ x: 0, w: 2 }] }), blocks: [builtin("notes", 1, 0)] }, "blocks.0"],
      [{ ...doc, blocks: [builtin("notes", 0, 0, 1, 2)] }, "blocks.0"],
      [{ ...withRow({ stacks: [{ ...stack, rows: [stack.rows[0]] }] }), blocks: [] }, "grid.rows.0.stacks.0.rows"],
      [{ ...withRow({ stacks: [{ ...stack, w: 2 }] }), blocks: [] }, "grid.rows.0.stacks.0"],
      [{ ...withRow({ stacks: [stack] }), blocks: [builtin("notes", 1, 0)] }, "blocks.0"],
      [{ ...withRow({ stacks: [stack] }), blocks: [builtin("notes", 0, 0, 1, 1, { at: 1, sub: 2 })] }, "blocks.0"],
      [{ ...withRow({ stacks: [{ ...stack, rows: [stack.rows[0], { ...stack.rows[1], cols: [9000] }] }] }), blocks: [] }, "grid.rows.0.stacks.0.rows.1.cols"],
    ];
    for (const [value, path] of cases) {
      expect(paths(value), path).toContain(path);
      const parsed = layoutDocSchema.safeParse(value);
      expect(parsed.success, path).toBe(false);
      expect(parsed.error?.issues.map((issue) => issue.path.join(".")), path).toContain(path);
    }
  });

  it("ignores the placement of hidden, deleted and removed blocks", () => {
    expect(paths({ ...doc, blocks: [builtin("notes", 0, 0), builtin("event-notes", 0, 0, 1, 1, { hidden: true })] })).toEqual([]);
  });
});

describe("rendering", () => {
  it("sizes tracks as (usable size − gaps) × share, rows as their % of the screen height", () => {
    expect(trackPixels(1012, [2500, 7500], 12)).toEqual([250, 750]);
    expect(rowPixels([2500], 1008)).toEqual([252]);
    expect(columnEdge([2500, 7500], 1, 12)).toBe("calc((100% - 12px) * 0.25 + 12px)");
  });

  it("collapses a line's column, a row or a sub-row whose only occupants are absent; keeps what was authored empty", () => {
    const rows = [row([5000, 5000], 3000), row([5000, 5000], 3000), row([10000], 4000)];
    const shown = [builtin("a", 0, 0), builtin("gone", 1, 0), builtin("absent", 0, 1)];
    const present = [shown[0]];
    const view = viewGrid({ rows }, shown, present);
    // Row 1 keeps column 1; row 2 held only an absent block; row 3 was authored empty.
    expect(view.grid.rows.map((r) => r.cols)).toEqual([[5000], [10000]]);
    expect(view.items).toEqual([builtin("a", 0, 0)]);
    const stacked = [row([5000, 5000], 3000, { stacks: [{ x: 1, w: 1, rows: [{ height: 1000, cols: [10000], merges: [] }, { height: 1000, cols: [10000], merges: [] }] }] })];
    const inStack = [builtin("a", 0, 0), builtin("s0", 0, 0, 1, 1, { at: 1, sub: 0 }), builtin("s1", 0, 0, 1, 1, { at: 1, sub: 1 })];
    const pruned = viewGrid({ rows: stacked }, inStack, [inStack[0], inStack[2]]);
    expect(pruned.grid.rows[0].stacks[0].rows).toHaveLength(1);
    expect(pruned.items.map((i) => [i.id, i.at, i.sub])).toEqual([["a", undefined, undefined], ["s1", 1, 0]]);
  });

  it("collapses a row or a sub-row whose cards are all folded (FLOW-422)", () => {
    const items = [builtin("a", 0, 0), builtin("b", 1, 0), builtin("s", 0, 0, 1, 1, { at: 1, sub: 0 })];
    expect(lineFolded(items, { y: 0 }, new Set(["a", "b", "s"]))).toBe(true);
    expect(lineFolded(items, { y: 0 }, new Set(["a"]))).toBe(false);
    expect(lineFolded(items, { y: 0, at: 1, sub: 0 }, new Set(["s"]))).toBe(true);
    expect(lineFolded(items, { y: 1 }, new Set(["a"]))).toBe(false);
  });
});

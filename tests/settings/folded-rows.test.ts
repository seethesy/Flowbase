// @vitest-environment node
import { expect, it } from "vitest";
import { foldedRows, growingRowTemplate } from "../../shared/page-grid";

// FLOW-422: a row whose present cards are all folded collapses to their
// headers; rows with an unfolded card, and rows no card covers, keep their
// set height.
const kept = { cols: [0, 1], rows: [0, 1, 2, 3] };
const blocks = [
  { id: "a", x: 0, y: 0, w: 2, h: 1 },
  { id: "b", x: 0, y: 1, w: 1, h: 1 },
  { id: "c", x: 1, y: 1, w: 1, h: 1 },
  { id: "d", x: 0, y: 3, w: 2, h: 1 },
];

it("collapses only rows whose covering cards are all folded", () => {
  expect(foldedRows(blocks, kept, new Set())).toEqual([false, false, false, false]);
  expect(foldedRows(blocks, kept, new Set(["a"]))).toEqual([true, false, false, false]);
  expect(foldedRows(blocks, kept, new Set(["b"]))).toEqual([false, false, false, false]);
  expect(foldedRows(blocks, kept, new Set(["b", "c"]))).toEqual([false, true, false, false]);
  // Row 3 holds no card: it keeps its authored space.
  expect(foldedRows(blocks, kept, new Set(["a", "b", "c", "d"]))).toEqual([true, true, false, true]);
});

it("a folded card spanning rows collapses each row it alone covers", () => {
  const tall = [{ id: "t", x: 0, y: 0, w: 1, h: 2 }, { id: "u", x: 1, y: 1, w: 1, h: 1 }];
  expect(foldedRows(tall, { cols: [0, 1], rows: [0, 1] }, new Set(["t"]))).toEqual([true, false]);
});

it("collapsed rows size to their content; the others keep their minimum", () => {
  expect(growingRowTemplate([100, 200])).toBe("minmax(100px, auto) minmax(200px, auto)");
  expect(growingRowTemplate([100, 200], [true, false])).toBe("auto minmax(200px, auto)");
});

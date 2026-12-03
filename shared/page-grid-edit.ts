// Editing operations on a version 5 page grid (FLOW-454, FLOW-458): move,
// merge, add and remove columns and rows, resize, stack. Only the editors use
// them, so they load with the editors and stay out of the app's first chunk;
// viewing, converting and validating stay in ./page-grid.

import {
  blockShown,
  capital,
  clampRow,
  covers,
  getLine,
  inStack,
  isSlot,
  itemsIn,
  itemsInRow,
  itemsInStack,
  lineName,
  lineOf,
  listNames,
  MAX_GRID_ROWS,
  MAX_ROW,
  MIN_ROW,
  newLine,
  NEW_ROW,
  newRow,
  occupant,
  overlaps,
  place,
  placeName,
  plainName,
  refuse,
  sameLine,
  sameSlot,
  SHARE_TOTAL,
  slotAt,
  slotOf,
  stackAt,
  withBlocks,
  withLine,
  type CellRef,
  type GridDoc,
  type GridItem,
  type GridResult,
  type GridStack,
  type LineRef,
  type Move,
  type Names,
  type PageGridSpec,
  type Slot,
  type Span,
  type Target,
  boxGridDoc,
  emptySlots,
  fromBoxGridDoc,
} from "./page-grid";
import type { BoxGrid } from "./layout";
import { dragDivider, insertShare, removeShare, setShare } from "./grid-tracks-edit";

export * from "./grid-tracks-edit";

const findShown = <D extends GridDoc>(doc: D, id: string): D["blocks"][number] | undefined =>
  doc.blocks.find((block) => block.id === id && blockShown(block));

const lockedReason = (names: Names, block: GridItem) => `${names(block.id)} is locked. Unlock it first.`;

// Place or move a block into a cell or merged area; an occupied one swaps.
// A locked block neither moves nor is swapped away (FLOW-455).
export function moveBlock<D extends GridDoc>(doc: D, id: string, to: CellRef, names: Names = plainName): GridResult<D> {
  const block = findShown(doc, id);
  if (!block) return refuse("That block isn't on the grid.");
  const target = slotAt(doc.grid, to);
  if (!target) return refuse("That place isn't a cell of the grid.");
  const from = slotOf(block);
  if (sameSlot(target, from)) return refuse(`${names(id)} is already there.`, { highlight: [target] });
  if (block.locked) return refuse(lockedReason(names, block), { highlight: [from] });
  const other = occupant(doc, target);
  if (other?.locked) return refuse(lockedReason(names, other), { highlight: [target] });
  const blocks = doc.blocks.map((b) => (b === block ? place(b, target) : b === other ? place(b, from) : b));
  const moves: Move[] = [{ id, from, to: target }, ...(other ? [{ id: other.id, from: target, to: from }] : [])];
  const message = other
    ? `Swap ${names(id)} with ${names(other.id)}: ${names(id)} goes to ${placeName(target)}, ${names(other.id)} to ${placeName(from)}.`
    : `Move ${names(id)} to ${placeName(target)}.`;
  return { ok: true, doc: withBlocks(doc, blocks), outcome: { message, moves, highlight: [target, ...(other ? [from] : [])] } };
}

// Merge cells of one line, absorbing any merged area the span touches. A
// merged area holds one block: with several inside, the merge is refused and
// the blocks to move out are named. A row's stack can't be merged into.
export function mergeCells<D extends GridDoc>(doc: D, area: Slot, names: Names = plainName): GridResult<D> {
  const line = getLine(doc.grid, area);
  if (!line || area.x < 0 || area.w < 1 || area.x + area.w > line.cols.length) return refuse("Pick cells inside the grid.");
  let merged: Span = { x: area.x, w: area.w };
  for (let changed = true; changed; ) {
    changed = false;
    for (const m of line.merges)
      if (overlaps(m, merged) && !(m.x >= merged.x && m.x + m.w <= merged.x + merged.w)) {
        const x = Math.min(m.x, merged.x);
        merged = { x, w: Math.max(m.x + m.w, merged.x + merged.w) - x };
        changed = true;
      }
  }
  const slot: Slot = { ...lineOf(area), ...merged };
  if (merged.w < 2) return refuse("Pick two or more cells next to each other in one row to merge.", { highlight: [slot] });
  if (!inStack(area) && doc.grid.rows[area.y].stacks.some((stack) => overlaps(stack, merged)))
    return refuse("A cell split into a stack can't be merged. Unstack it first.", { highlight: [slot] });
  if (line.merges.some((m) => m.x === merged.x && m.w === merged.w)) return refuse("Those cells are already merged.", { highlight: [slot] });
  const inside = itemsIn(doc.blocks, area).filter((block) => overlaps(block, merged));
  if (inside.length > 1)
    return refuse(`Move ${listNames(inside.map((block) => names(block.id)))} out first: a merged area holds one element.`, {
      highlight: inside.map(slotOf),
    });
  if (inside[0]?.locked) return refuse(lockedReason(names, inside[0]), { highlight: [slotOf(inside[0])] });
  const grid = withLine(doc.grid, area, (l) => ({
    ...l,
    merges: [...l.merges.filter((m) => !(m.x >= merged.x && m.x + m.w <= merged.x + merged.w)), merged].sort((a, b) => a.x - b.x),
  }));
  const blocks = doc.blocks.map((block) => (block === inside[0] ? place(block, slot) : block));
  const message = inside[0] ? `Merge ${placeName(slot)}; ${names(inside[0].id)} fills it.` : `Merge ${placeName(slot)} into one area.`;
  return {
    ok: true,
    doc: withBlocks(doc, blocks, grid),
    outcome: { message, moves: inside[0] ? [{ id: inside[0].id, from: slotOf(inside[0]), to: slot }] : [], highlight: [slot] },
  };
}

// Split the merged area holding a cell back into cells; its block moves to the
// area's first cell.
export function unmergeRegion<D extends GridDoc>(doc: D, cell: CellRef, names: Names = plainName): GridResult<D> {
  const line = getLine(doc.grid, cell);
  const merge = line?.merges.find((m) => covers(m, cell.x));
  if (!line || !merge) return refuse("That cell isn't merged.");
  const area: Slot = { ...lineOf(cell), ...merge };
  if (!inStack(cell) && doc.grid.rows[cell.y].stacks.some((stack) => overlaps(stack, merge)))
    return refuse("That area is split into a stack. Unstack it first.", { highlight: [area] });
  const first: Slot = { ...lineOf(cell), x: merge.x, w: 1 };
  const inside = occupant(doc, area);
  if (inside?.locked) return refuse(lockedReason(names, inside), { highlight: [area] });
  const blocks = doc.blocks.map((block) => (block === inside ? place(block, first) : block));
  const grid = withLine(doc.grid, cell, (l) => ({ ...l, merges: l.merges.filter((m) => m !== merge) }));
  const message = inside ? `Unmerge ${placeName(area)}; ${names(inside.id)} moves to ${placeName(first)}.` : `Unmerge ${placeName(area)}.`;
  return {
    ok: true,
    doc: withBlocks(doc, blocks, grid),
    outcome: { message, moves: inside ? [{ id: inside.id, from: area, to: first }] : [], highlight: [area] },
  };
}

// A span after a column is inserted at `at`: one spanning the insert point
// grows to include the new column.
const shiftSpan = <S extends Span>(span: S, at: number): S =>
  span.x >= at ? { ...span, x: span.x + 1 } : at < span.x + span.w ? { ...span, w: span.w + 1 } : span;
// A span after column `index` is removed; null when nothing is left of it.
const shrinkSpan = <S extends Span>(span: S, index: number): S | null => {
  if (span.x > index) return { ...span, x: span.x - 1 };
  if (covers(span, index)) return span.w > 1 ? { ...span, w: span.w - 1 } : null;
  return span;
};

// Add a column to one line at position `at` (0 = first, n = after the last):
// it gets 1/(n+1) and the line's other columns shrink proportionally. Other
// rows keep their columns (FLOW-454).
export function addColumn<D extends GridDoc>(doc: D, ref: LineRef, at: number): GridResult<D> {
  const line = getLine(doc.grid, ref);
  if (!line) return refuse("That row isn't on the grid.");
  const shares = insertShare(line.cols, at, "cols");
  if (!shares.ok) return refuse(shares.reason.replace("A page grid holds", "A row holds"));
  const top = !inStack(ref);
  let grid = withLine(doc.grid, ref, (l) => ({ ...l, cols: shares.shares, merges: l.merges.map((m) => shiftSpan(m, at)) }));
  if (top) grid = { rows: grid.rows.map((row, y) => (y === ref.y ? { ...row, stacks: row.stacks.map((s) => shiftSpan(s, at)) } : row)) };
  const blocks = doc.blocks.map((block) => {
    if (block.removed) return block;
    if (sameLine(block, ref)) return shiftSpan(block, at);
    // A row's new column moves its stacks' contents with the stack.
    if (top && inStack(block) && block.y === ref.y && block.at! >= at) return { ...block, at: block.at! + 1 };
    return block;
  });
  return {
    ok: true,
    doc: withBlocks(doc, blocks, grid),
    outcome: {
      message: `Add column ${at + 1} to ${lineName(ref)}; its other columns shrink to make room. Other rows keep theirs.`,
      moves: [],
      highlight: [{ ...lineOf(ref), x: at, w: 1 }],
    },
  };
}

// Remove a column from one line; its share goes to the line's others. Merged
// areas and stacks crossing it shrink. A block sitting only in it, or a stack
// that is only it, must go first.
export function removeColumn<D extends GridDoc>(doc: D, ref: LineRef, index: number, names: Names = plainName): GridResult<D> {
  const line = getLine(doc.grid, ref);
  if (!line || index < 0 || index >= line.cols.length) return refuse("That column isn't on the grid.");
  const column: Slot = { ...lineOf(ref), x: index, w: 1 };
  if (line.cols.length === 1) return refuse(`${capital(lineName(ref))} keeps at least one column.`, { highlight: [column] });
  const inside = itemsIn(doc.blocks, ref).filter((block) => block.x === index && block.w === 1);
  if (inside.length)
    return refuse(`Move ${listNames(inside.map((block) => names(block.id)))} out of column ${index + 1} first.`, { highlight: inside.map(slotOf) });
  const top = !inStack(ref);
  const row = doc.grid.rows[ref.y];
  if (top && row.stacks.some((stack) => stack.x === index && stack.w === 1))
    return refuse(`Column ${index + 1} is split into a stack. Unstack it first.`, { highlight: [column] });
  const shares = removeShare(line.cols, index, "cols");
  if (!shares.ok) return refuse(shares.reason);
  let grid = withLine(doc.grid, ref, (l) => ({
    ...l,
    cols: shares.shares,
    merges: l.merges.map((m) => shrinkSpan(m, index)).filter((m): m is Span => Boolean(m && m.w >= 2)),
  }));
  if (top)
    grid = {
      rows: grid.rows.map((r, y) =>
        y === ref.y ? { ...r, stacks: r.stacks.map((s) => shrinkSpan(s, index)).filter((s): s is GridStack => Boolean(s)) } : r),
    };
  const crossing = itemsIn(doc.blocks, ref).filter((block) => covers(block, index));
  const blocks = doc.blocks.map((block) => {
    if (block.removed) return block;
    if (sameLine(block, ref)) return shrinkSpan(block, index) ?? { ...block, x: Math.max(0, Math.min(block.x, shares.shares.length - 1)), w: 1 };
    if (top && inStack(block) && block.y === ref.y && block.at! > index) return { ...block, at: block.at! - 1 };
    return block;
  });
  const message = crossing.length
    ? `Remove column ${index + 1} of ${lineName(ref)}; ${listNames(crossing.map((block) => names(block.id)))} ${crossing.length > 1 ? "shrink" : "shrinks"}.`
    : `Remove column ${index + 1} of ${lineName(ref)}.`;
  return { ok: true, doc: withBlocks(doc, blocks, grid), outcome: { message, moves: [], highlight: [column] } };
}

// Where rows are added and removed: the page's rows, or one stack's sub-rows.
export type RowScope = { y?: undefined } | { y: number; at: number };
const scopeStack = (grid: PageGridSpec, scope: RowScope) => (scope.y === undefined ? undefined : stackAt(grid, scope.y, scope.at));
const scopeLine = (scope: RowScope, index: number): LineRef => (scope.y === undefined ? { y: index } : { y: scope.y, at: scope.at, sub: index });

// Add a row at position `at`: 20% of the screen height (a stack's sub-row: its
// neighbour's height), with its neighbour's columns. The other rows keep their
// heights and columns.
export function addRow<D extends GridDoc>(doc: D, scope: RowScope, at: number): GridResult<D> {
  if (scope.y === undefined) {
    const count = doc.grid.rows.length;
    if (count >= MAX_GRID_ROWS) return refuse(`A grid holds at most ${MAX_GRID_ROWS} rows.`);
    const neighbour = doc.grid.rows[Math.max(0, Math.min(at - 1, count - 1))];
    const rows = [...doc.grid.rows];
    rows.splice(at, 0, newRow(neighbour?.cols ?? [SHARE_TOTAL]));
    const blocks = doc.blocks.map((block) => (!block.removed && block.y >= at ? { ...block, y: block.y + 1 } : block));
    const slot: Slot = { y: at, x: 0, w: rows[at].cols.length };
    return {
      ok: true,
      doc: withBlocks(doc, blocks, { rows }),
      outcome: { message: `Add row ${at + 1} at ${NEW_ROW / 100}% of the screen height; the other rows keep theirs.`, moves: [], highlight: [slot] },
    };
  }
  const stack = scopeStack(doc.grid, scope);
  if (!stack) return refuse("That stack isn't on the grid.");
  if (stack.rows.length >= MAX_GRID_ROWS) return refuse(`A stack holds at most ${MAX_GRID_ROWS} rows.`);
  const neighbour = stack.rows[Math.max(0, Math.min(at - 1, stack.rows.length - 1))];
  const lines = [...stack.rows];
  lines.splice(at, 0, newLine(neighbour.cols, neighbour.height));
  const grid: PageGridSpec = {
    rows: doc.grid.rows.map((row, y) => (y === scope.y ? { ...row, stacks: row.stacks.map((s) => (s === stack ? { ...s, rows: lines } : s)) } : row)),
  };
  const blocks = doc.blocks.map((block) =>
    !block.removed && block.y === scope.y && inStack(block) && block.at === scope.at && block.sub! >= at ? { ...block, sub: block.sub! + 1 } : block);
  return {
    ok: true,
    doc: withBlocks(doc, blocks, grid),
    outcome: { message: `Add stack row ${at + 1} in row ${scope.y + 1}.`, moves: [], highlight: [{ ...scopeLine(scope, at), x: 0, w: neighbour.cols.length }] },
  };
}

// Remove a row (or a stack's sub-row) holding no element. The others keep
// their heights. A stack keeps at least two rows: Unstack instead.
export function removeRow<D extends GridDoc>(doc: D, scope: RowScope, index: number, names: Names = plainName): GridResult<D> {
  if (scope.y === undefined) {
    const row = doc.grid.rows[index];
    if (!row) return refuse("That row isn't on the grid.");
    const whole: Slot = { y: index, x: 0, w: row.cols.length };
    if (doc.grid.rows.length === 1) return refuse("A grid keeps at least one row.", { highlight: [whole] });
    const inside = itemsInRow(doc.blocks, index);
    if (inside.length)
      return refuse(`Move ${listNames(inside.map((block) => names(block.id)))} out of row ${index + 1} first.`, { highlight: inside.map(slotOf) });
    const rows = doc.grid.rows.filter((_, y) => y !== index);
    // Hidden and deleted blocks keep a restore hint inside the grid.
    const blocks = doc.blocks.map((block) => {
      if (block.removed || block.y < index) return block;
      if (block.y > index) return { ...block, y: block.y - 1 };
      return place(block, { y: Math.min(index, rows.length - 1), x: 0, w: 1 });
    });
    return { ok: true, doc: withBlocks(doc, blocks, { rows }), outcome: { message: `Remove row ${index + 1}.`, moves: [], highlight: [whole] } };
  }
  const stack = scopeStack(doc.grid, scope);
  const line = stack?.rows[index];
  if (!stack || !line) return refuse("That stack row isn't on the grid.");
  const ref = scopeLine(scope, index);
  const whole: Slot = { ...ref, x: 0, w: line.cols.length };
  if (stack.rows.length <= 2) return refuse("A stack keeps at least two rows. Unstack it instead.", { highlight: [whole] });
  const inside = itemsIn(doc.blocks, ref);
  if (inside.length)
    return refuse(`Move ${listNames(inside.map((block) => names(block.id)))} out of ${lineName(ref)} first.`, { highlight: inside.map(slotOf) });
  const grid: PageGridSpec = {
    rows: doc.grid.rows.map((row, y) =>
      y === scope.y ? { ...row, stacks: row.stacks.map((s) => (s === stack ? { ...s, rows: s.rows.filter((_, k) => k !== index) } : s)) } : row),
  };
  const blocks = doc.blocks.map((block) => {
    if (block.removed || block.y !== scope.y || !inStack(block) || block.at !== scope.at || block.sub! < index) return block;
    if (block.sub! > index) return { ...block, sub: block.sub! - 1 };
    return place(block, { ...scopeLine(scope, Math.min(index, stack.rows.length - 2)), x: 0, w: 1 });
  });
  return { ok: true, doc: withBlocks(doc, blocks, grid), outcome: { message: `Remove ${lineName(ref)}.`, moves: [], highlight: [whole] } };
}

// A line's height, exactly (refused outside 5%–200% of the screen height), or
// clamped to the range and the 0.1% step (dragging an edge).
export function setLineHeight<D extends GridDoc>(doc: D, ref: LineRef, value: number): GridResult<D> {
  const line = getLine(doc.grid, ref);
  if (!line) return refuse("That row isn't on the grid.");
  const target = Math.round(value);
  if (target < MIN_ROW) return refuse(`${capital(lineName(ref))} can't be under ${MIN_ROW / 100}% of the screen height.`);
  if (target > MAX_ROW) return refuse(`${capital(lineName(ref))} can't be over ${MAX_ROW / 100}% of the screen height.`);
  return {
    ok: true,
    doc: withBlocks(doc, doc.blocks, withLine(doc.grid, ref, (l) => ({ ...l, height: target }))),
    outcome: { message: `${capital(lineName(ref))} is ${target / 100}% of the screen height; the other rows keep theirs.`, moves: [], highlight: [] },
  };
}
export const resizeLine = <D extends GridDoc>(doc: D, ref: LineRef, value: number): D =>
  withBlocks(doc, doc.blocks, withLine(doc.grid, ref, (l) => ({ ...l, height: clampRow(value) })));
// One column of a line to an exact share; the line's others scale to fit.
export function setColumnShare<D extends GridDoc>(doc: D, ref: LineRef, index: number, value: number): GridResult<D> {
  const line = getLine(doc.grid, ref);
  if (!line) return refuse("That row isn't on the grid.");
  const result = setShare(line.cols, index, value, "cols");
  if (!result.ok) return refuse(result.reason);
  return {
    ok: true,
    doc: withBlocks(doc, doc.blocks, withLine(doc.grid, ref, (l) => ({ ...l, cols: result.shares }))),
    outcome: { message: `Column ${index + 1} of ${lineName(ref)} is ${value / 100}%; its other columns scale to fit.`, moves: [], highlight: [] },
  };
}
// The divider after column `index` of one line, dragged: only it and the next
// column of that line change (FLOW-454 AC2).
export const dragLineDivider = <D extends GridDoc>(doc: D, ref: LineRef, index: number, first: number): D =>
  withBlocks(doc, doc.blocks, withLine(doc.grid, ref, (l) => ({ ...l, cols: dragDivider(l.cols, index, first) })));

// Split a row's cell or merged area into a stack of `count` sub-rows, each
// one column wide and the row's height shared between them; its element goes
// to the first sub-row. A stack's own cells aren't split again.
export function splitIntoStack<D extends GridDoc>(doc: D, slot: Slot, count = 2, names: Names = plainName): GridResult<D> {
  if (inStack(slot)) return refuse("A stack's cells can't be split again.", { highlight: [slot] });
  const row = doc.grid.rows[slot.y];
  if (row?.stacks.some((stack) => overlaps(stack, slot))) return refuse("That cell is already a stack.", { highlight: [slot] });
  if (!row || !isSlot(doc.grid, slot)) return refuse("Pick one cell or merged area to split.");
  if (count < 2 || count > MAX_GRID_ROWS) return refuse(`A stack has 2 to ${MAX_GRID_ROWS} rows.`);
  const inside = occupant(doc, slot);
  if (inside?.locked) return refuse(lockedReason(names, inside), { highlight: [slot] });
  const height = clampRow(row.height / count);
  const stack: GridStack = { x: slot.x, w: slot.w, rows: Array.from({ length: count }, () => newLine([SHARE_TOTAL], height)) };
  const grid: PageGridSpec = {
    rows: doc.grid.rows.map((r, y) => (y === slot.y ? { ...r, stacks: [...r.stacks, stack].sort((a, b) => a.x - b.x) } : r)),
  };
  const first: Slot = { y: slot.y, at: slot.x, sub: 0, x: 0, w: 1 };
  const blocks = doc.blocks.map((block) => (block === inside ? place(block, first) : block));
  const message = `Split ${placeName(slot)} into a stack of ${count} rows${inside ? `; ${names(inside.id)} goes to its first row` : ""}.`;
  return {
    ok: true,
    doc: withBlocks(doc, blocks, grid),
    outcome: { message, moves: inside ? [{ id: inside.id, from: slot, to: first }] : [], highlight: [slot] },
  };
}

// Turn a stack back into one cell (or merged area). It holds one element at
// most, which fills the cell.
export function unstack<D extends GridDoc>(doc: D, y: number, at: number, names: Names = plainName): GridResult<D> {
  const stack = stackAt(doc.grid, y, at);
  if (!stack) return refuse("That cell isn't a stack.");
  const host: Slot = { y, x: stack.x, w: stack.w };
  const inside = itemsInStack(doc.blocks, y, at);
  if (inside.length > 1)
    return refuse(`Move ${listNames(inside.map((block) => names(block.id)))} out first: a cell holds one element.`, { highlight: inside.map(slotOf) });
  if (inside[0]?.locked) return refuse(lockedReason(names, inside[0]), { highlight: [host] });
  const grid: PageGridSpec = { rows: doc.grid.rows.map((row, k) => (k === y ? { ...row, stacks: row.stacks.filter((s) => s !== stack) } : row)) };
  const blocks = doc.blocks.map((block) => {
    if (block === inside[0]) return place(block, host);
    // Hidden and deleted blocks of the stack keep a hint in the cell.
    if (!block.removed && block.y === y && inStack(block) && block.at === at) return place(block, host);
    return block;
  });
  const message = inside[0] ? `Unstack ${placeName(host)}; ${names(inside[0].id)} fills it.` : `Unstack ${placeName(host)}.`;
  return {
    ok: true,
    doc: withBlocks(doc, blocks, grid),
    outcome: { message, moves: inside[0] ? [{ id: inside[0].id, from: slotOf(inside[0]), to: host }] : [], highlight: [host] },
  };
}

// Puts a block (new, or restored) into an empty slot, or into a new
// one-column row at the bottom. Replaces a block of the same id in place.
function putBlock<D extends GridDoc>(doc: D, block: D["blocks"][number], target: Target, names: Names, verb: string): GridResult<D> {
  let base: D = doc;
  let slot: Slot;
  if (target === "bottom") {
    if (doc.grid.rows.length >= MAX_GRID_ROWS) return refuse(`A grid holds at most ${MAX_GRID_ROWS} rows.`);
    base = withBlocks(doc, doc.blocks, { rows: [...doc.grid.rows, newRow()] });
    slot = { y: doc.grid.rows.length, x: 0, w: 1 };
  } else {
    const found = slotAt(doc.grid, target);
    if (!found) return refuse("That place isn't a cell of the grid.");
    slot = found;
    const other = occupant(doc, slot);
    if (other && other.id !== block.id) return refuse(`That cell holds ${names(other.id)}. Pick an empty one.`, { highlight: [slot] });
  }
  const placed = place(block, slot);
  const exists = base.blocks.some((b) => b.id === block.id);
  const blocks = exists ? base.blocks.map((b) => (b.id === block.id ? placed : b)) : [...base.blocks, placed];
  return {
    ok: true,
    doc: withBlocks(base, blocks),
    outcome: {
      message: `${names(block.id)} ${verb} ${target === "bottom" ? "a new row at the bottom" : placeName(slot)}.`,
      moves: [{ id: block.id, from: null, to: slot }],
      highlight: [slot],
    },
  };
}

// Add a new block (Add card, Add text) into a chosen empty slot, or a new row
// at the bottom.
export function addBlock<D extends GridDoc>(doc: D, block: D["blocks"][number], target: Target, names: Names = plainName): GridResult<D> {
  return putBlock(doc, block, target, names, "goes into");
}

// Show a hidden block or restore a deleted one: to its last place when that
// is still one empty slot, else to the place the Admin picks (FLOW-319 A3).
export function restoreBlock<D extends GridDoc>(doc: D, id: string, target?: Target, names: Names = plainName): GridResult<D> {
  const block = doc.blocks.find((b) => b.id === id);
  if (!block || block.removed) return refuse("That block can't be restored.");
  const restored = { ...block } as D["blocks"][number];
  delete restored.hidden;
  delete restored.deleted;
  if (target) return putBlock(doc, restored, target, names, "returns to");
  const hint = slotOf(block);
  if (isSlot(doc.grid, hint) && !occupant(doc, hint)) return putBlock(doc, restored, hint, names, "returns to");
  return refuse(`${names(id)}'s last place is taken or gone. Pick an empty cell, or a new row at the bottom.`, { needsPlace: true });
}

// A restored box (FLOW-390): back to its last cell when that is still one free
// cell or merged area, else the first empty cell, else a new row at the bottom.
export function placeRestoredBox(container: BoxGrid, id: string): BoxGrid {
  const doc = boxGridDoc(container);
  const box = doc.blocks.find((b) => b.id === id);
  if (!box) return container;
  const others = { ...doc, blocks: doc.blocks.filter((b) => b.id !== id) };
  if (isSlot(doc.grid, slotOf(box)) && !occupant(others, slotOf(box))) return container;
  const empty = emptySlots(others)[0];
  const result = addBlock(others, { ...box, x: 0, y: 0, w: 1, h: 1 }, empty ?? "bottom");
  return result.ok ? fromBoxGridDoc(result.doc) : container;
}

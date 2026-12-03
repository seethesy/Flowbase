import type { BoxGrid, BoxGridV4, LayoutBlock, LayoutBox, LayoutDoc, LayoutDocV4, StoredLayoutDoc } from "./layout";
import {
  apportion,
  clampRow,
  dragDivider,
  insertShare,
  MAX_GRID_COLUMNS,
  MAX_GRID_ROWS,
  MAX_ROW,
  MIN_ROW,
  MIN_SHARE,
  NEW_ROW,
  removeShare,
  setShare,
  SHARE_TOTAL,
  sum,
  withMinimum,
} from "./grid-tracks";
import { asV4, BOX_ROW, boxGridOfV4, type PageGridSpecV4, type Rect } from "./page-grid-v4";

export * from "./grid-tracks";
export { BOX_ROW, BOX_GAP_PX, BOX_ROW_PX, boxRowsToPx, CONVERT_SCREEN_PX, convertBoxes, convertV1, convertV2 } from "./page-grid-v4";
export type { PageGridSpecV4, Rect } from "./page-grid-v4";

// The page grid, version 5 (FLOW-454, "Workspace Builder"). A page is a stack
// of rows. Each row is its own height, a percentage of the screen height
// (FLOW-357: 5% to 200%, no total, so changing one row never resizes another),
// and has its own columns: shares of the content width in basis points
// (1% = 100) totalling exactly 10000. Cells next to each other in a row can be
// merged; a cell (or merged area) can instead be split into a stack of
// sub-rows, each with its own height and its own columns like a row, which
// lets one tall element sit beside two short ones. Merging across rows is
// gone: a version 4 region spanning rows converts into stacks (convertV4).
//
// One element sits in each cell or merged area; empty cells keep their space.
// An element's place is its line (row `y`, or sub-row `sub` of the stack at
// column `at` of row y) and its columns in that line (`x`, `w`); `h` is
// always 1. Card grids (FLOW-390: field boxes inside a field card or a Boxes
// card) use the same model and the same operations, as { grid, blocks }.
//
// Pure functions only. Only type imports from ./layout, which imports this
// file's functions.

export type Span = { x: number; w: number };
// A row or a stack's sub-row: its height, its columns, its merged cells.
export type GridLine = { height: number; cols: number[]; merges: Span[] };
// A cell or merged area of a row split into sub-rows.
export type GridStack = Span & { rows: GridLine[] };
export type GridRow = GridLine & { stacks: GridStack[] };
export type PageGridSpec = { rows: GridRow[] };
// A line: row y, or sub-row `sub` of the stack at column `at` of row y.
export type LineRef = { y: number; at?: number; sub?: number };
// A cell or merged area: its line and its columns there.
export type Slot = LineRef & Span;
// One cell, by its line and column.
export type CellRef = LineRef & { x: number };
export type Refusal = { ok: false; reason: string; highlight?: Slot[]; needsPlace?: boolean };
export type Move = { id: string; from: Slot | null; to: Slot };
export type Outcome = { message: string; moves: Move[]; highlight: Slot[] };
// Anything placed on a grid: page blocks, and boxes on a card's grid.
export type GridItem = Rect & {
  id: string;
  kind: string;
  at?: number;
  sub?: number;
  hidden?: boolean;
  deleted?: unknown;
  removed?: true;
  locked?: boolean;
  fill?: boolean;
};
export type GridDoc<I extends GridItem = GridItem> = { grid: PageGridSpec; blocks: I[] };
export type GridResult<D = LayoutDoc> = { ok: true; doc: D; outcome: Outcome } | Refusal;
// A block's name in outcome messages.
export type Names = (id: string) => string;
export type Target = CellRef | "bottom";

const refuse = (reason: string, extra: Partial<Refusal> = {}): Refusal => ({ ok: false, reason, ...extra });
const plainName: Names = (id) => id;
const listNames = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
const range = (noun: string, from: number, length: number) =>
  length === 1 ? `${noun} ${from + 1}` : `${noun}s ${from + 1}–${from + length}`;

// ---- Lines and slots ---------------------------------------------------------------

export const newLine = (cols: number[] = [SHARE_TOTAL], height = NEW_ROW): GridLine => ({ height, cols: [...cols], merges: [] });
export const newRow = (cols: number[] = [SHARE_TOTAL], height = NEW_ROW): GridRow => ({ ...newLine(cols, height), stacks: [] });
export const inStack = (ref: LineRef) => ref.at !== undefined && ref.sub !== undefined;
// A line reference with nothing else in it.
export const lineOf = (ref: LineRef): LineRef => (inStack(ref) ? { y: ref.y, at: ref.at, sub: ref.sub } : { y: ref.y });
export const sameLine = (a: LineRef, b: LineRef) =>
  a.y === b.y && (inStack(a) ? inStack(b) && a.at === b.at && a.sub === b.sub : !inStack(b));
export const slotOf = (item: LineRef & Span): Slot => ({ ...lineOf(item), x: item.x, w: item.w });
export const sameSlot = (a: Slot, b: Slot) => sameLine(a, b) && a.x === b.x && a.w === b.w;
export const lineKey = (ref: LineRef) => (inStack(ref) ? `${ref.y}.${ref.at}.${ref.sub}` : `${ref.y}`);
export const slotKey = (slot: Slot) => `${lineKey(slot)}:${slot.x}`;
const overlaps = (a: Span, b: Span) => a.x < b.x + b.w && b.x < a.x + a.w;
const covers = (span: Span, x: number) => x >= span.x && x < span.x + span.w;

export function stackAt(grid: PageGridSpec, y: number, at: number): GridStack | undefined {
  return grid.rows[y]?.stacks.find((stack) => stack.x === at);
}
// A line, or undefined when the reference names none.
export function getLine(grid: PageGridSpec, ref: LineRef): GridLine | undefined {
  if (!inStack(ref)) return grid.rows[ref.y];
  return stackAt(grid, ref.y, ref.at!)?.rows[ref.sub!];
}
// The grid with one line changed.
export function withLine(grid: PageGridSpec, ref: LineRef, change: (line: GridLine) => GridLine): PageGridSpec {
  return {
    rows: grid.rows.map((row, y) => {
      if (y !== ref.y) return row;
      if (!inStack(ref)) return { ...row, ...change(row), stacks: row.stacks };
      return {
        ...row,
        stacks: row.stacks.map((stack) =>
          stack.x === ref.at ? { ...stack, rows: stack.rows.map((line, k) => (k === ref.sub ? change(line) : line)) } : stack),
      };
    }),
  };
}
// The cells and merged areas of a line, left to right. A row's stacks are
// not slots of the row: their sub-rows' slots are.
function lineSlots(line: GridLine, ref: LineRef, hosts: Span[] = []): Slot[] {
  const result: Slot[] = [];
  for (let x = 0; x < line.cols.length; ) {
    const host = hosts.find((h) => covers(h, x));
    const merge = line.merges.find((m) => covers(m, x));
    const span = host ?? merge ?? { x, w: 1 };
    if (!host) result.push({ ...lineOf(ref), x: span.x, w: span.w });
    x = span.x + span.w;
  }
  return result;
}
// The slot holding a cell; undefined outside the grid or on a stack's
// host cell (its sub-rows hold the slots).
export function slotAt(grid: PageGridSpec, cell: CellRef): Slot | undefined {
  const line = getLine(grid, cell);
  if (!line || cell.x < 0 || cell.x >= line.cols.length) return undefined;
  if (!inStack(cell) && grid.rows[cell.y].stacks.some((stack) => covers(stack, cell.x))) return undefined;
  const merge = line.merges.find((m) => covers(m, cell.x));
  return { ...lineOf(cell), x: merge?.x ?? cell.x, w: merge?.w ?? 1 };
}
export const isSlot = (grid: PageGridSpec, slot: Slot) => {
  const found = slotAt(grid, slot);
  return Boolean(found && sameSlot(found, slot));
};
// Every line, in reading order: each row, then its stacks' sub-rows.
export function allLines(grid: PageGridSpec): LineRef[] {
  return grid.rows.flatMap((row, y) => [
    { y },
    ...[...row.stacks].sort((a, b) => a.x - b.x).flatMap((stack) => stack.rows.map((_, sub) => ({ y, at: stack.x, sub }))),
  ]);
}
// Every slot in reading order: row by row; in a row left to right, a stack's
// slots where the stack sits, its sub-rows top to bottom.
export function allSlots(grid: PageGridSpec): Slot[] {
  return grid.rows.flatMap((row, y) => {
    const result: Slot[] = [];
    for (let x = 0; x < row.cols.length; ) {
      const stack = row.stacks.find((s) => covers(s, x));
      if (stack) {
        stack.rows.forEach((line, sub) => result.push(...lineSlots(line, { y, at: stack.x, sub })));
        x = stack.x + stack.w;
        continue;
      }
      const merge = row.merges.find((m) => covers(m, x));
      result.push({ y, x: merge?.x ?? x, w: merge?.w ?? 1 });
      x = (merge?.x ?? x) + (merge?.w ?? 1);
    }
    return result;
  });
}
// Reading order for anything placed on a grid (render order, tab order).
export const slotOrder = (a: Slot, b: Slot) =>
  a.y - b.y || (a.at ?? a.x) - (b.at ?? b.x) || (a.sub ?? -1) - (b.sub ?? -1) || a.x - b.x;

// ---- Names, for messages, labels and the breadcrumb -------------------------------

export const rowLabel = (y: number) => `Row ${y + 1}`;
export function placeName(slot: Slot) {
  const cols = range("column", slot.x, slot.w);
  return inStack(slot) ? `row ${slot.y + 1}, stack row ${slot.sub! + 1}, ${cols}` : `row ${slot.y + 1}, ${cols}`;
}
export function lineName(ref: LineRef) {
  return inStack(ref) ? `stack row ${ref.sub! + 1} in row ${ref.y + 1}` : `row ${ref.y + 1}`;
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ---- Blocks -------------------------------------------------------------------

const gone = (block: GridItem) => Boolean(block.deleted || block.removed);
// Shown on the grid: not deleted, removed or hidden. Hidden and deleted blocks
// keep their last placement only as a restore hint.
export const blockShown = (block: GridItem) => !gone(block) && !(block.kind === "builtin" && block.hidden);
// A block's place on the grid; null for a permanently removed one.
export const placementOf = (block: LayoutBlock): Slot | null => (block.removed ? null : slotOf(block));
export const occupant = <D extends GridDoc>(doc: D, slot: Slot): D["blocks"][number] | undefined =>
  doc.blocks.find((block) => blockShown(block) && sameSlot(slotOf(block), slot));
export const emptySlots = (doc: GridDoc) => allSlots(doc.grid).filter((slot) => !occupant(doc, slot));
// The shown items of a line.
export const itemsIn = <I extends GridItem>(items: I[], ref: LineRef) => items.filter((item) => blockShown(item) && sameLine(item, ref));
// The shown items of a row, its stacks' included.
export const itemsInRow = <I extends GridItem>(items: I[], y: number) => items.filter((item) => blockShown(item) && item.y === y);
const itemsInStack = <I extends GridItem>(items: I[], y: number, at: number) =>
  items.filter((item) => blockShown(item) && item.y === y && inStack(item) && item.at === at);

// ---- Validation (schema and server) ---------------------------------------------

export type GridProblem = { path: string; message: string };

function lineProblems(line: GridLine, path: string, name: string, problems: GridProblem[]) {
  if (!Number.isInteger(line.height) || line.height < MIN_ROW)
    problems.push({ path: `${path}.height`, message: `${capital(name)} is under ${MIN_ROW / 100}% of the screen height.` });
  else if (line.height > MAX_ROW)
    problems.push({ path: `${path}.height`, message: `${capital(name)} is over ${MAX_ROW / 100}% of the screen height.` });
  if (line.cols.length < 1 || line.cols.length > MAX_GRID_COLUMNS)
    problems.push({ path: `${path}.cols`, message: `A row has 1 to ${MAX_GRID_COLUMNS} columns.` });
  line.cols.forEach((share, index) => {
    if (!Number.isInteger(share) || share < MIN_SHARE)
      problems.push({ path: `${path}.cols.${index}`, message: `Column ${index + 1} of ${name} is under 1%.` });
  });
  if (sum(line.cols) !== SHARE_TOTAL) problems.push({ path: `${path}.cols`, message: `The columns of ${name} must total 100%.` });
  line.merges.forEach((merge, index) => {
    const at = `${path}.merges.${index}`;
    if (merge.x < 0 || merge.w < 2 || merge.x + merge.w > line.cols.length)
      problems.push({ path: at, message: `A merged area in ${name} spans two or more of its columns.` });
    if (line.merges.some((other, k) => k < index && overlaps(other, merge)))
      problems.push({ path: at, message: `Merged areas in ${name} can't overlap.` });
  });
}

export function gridProblems(doc: GridDoc): GridProblem[] {
  const problems: GridProblem[] = [];
  const { rows } = doc.grid;
  if (rows.length < 1 || rows.length > MAX_GRID_ROWS)
    problems.push({ path: "grid.rows", message: `A grid has 1 to ${MAX_GRID_ROWS} rows.` });
  rows.forEach((row, y) => {
    const path = `grid.rows.${y}`;
    lineProblems(row, path, `row ${y + 1}`, problems);
    row.stacks.forEach((stack, index) => {
      const at = `${path}.stacks.${index}`;
      const host = slotAt({ rows: [{ ...row, stacks: [] }] }, { y: 0, x: stack.x });
      if (!host || host.x !== stack.x || host.w !== stack.w)
        problems.push({ path: at, message: `A stack in row ${y + 1} fills exactly one cell or merged area.` });
      if (row.stacks.some((other, k) => k < index && overlaps(other, stack)))
        problems.push({ path: at, message: `Stacks in row ${y + 1} can't overlap.` });
      if (stack.rows.length < 2 || stack.rows.length > MAX_GRID_ROWS)
        problems.push({ path: `${at}.rows`, message: `A stack has 2 to ${MAX_GRID_ROWS} rows.` });
      stack.rows.forEach((line, sub) => lineProblems(line, `${at}.rows.${sub}`, `stack row ${sub + 1} in row ${y + 1}`, problems));
    });
  });
  const taken = new Map<string, string>();
  doc.blocks.forEach((block, index) => {
    if (!blockShown(block)) return;
    const path = `blocks.${index}`;
    if ((block.at === undefined) !== (block.sub === undefined)) {
      problems.push({ path, message: `"${block.id}" names a stack but not its row.` });
      return;
    }
    const line = getLine(doc.grid, block);
    if (!line) {
      problems.push({ path, message: `"${block.id}" sits outside the grid.` });
      return;
    }
    const slot = slotAt(doc.grid, block);
    if (block.h !== 1) problems.push({ path, message: `"${block.id}" spans one row.` });
    else if (!slot) problems.push({ path, message: `"${block.id}" sits outside the grid, or on a cell that is split into a stack.` });
    else if (slot.x !== block.x || slot.w !== block.w)
      problems.push({ path, message: `"${block.id}" must fill exactly one cell or merged area.` });
    const key = slotKey(slotOf(block));
    const other = taken.get(key);
    if (other) problems.push({ path, message: `"${block.id}" and "${other}" share a cell.` });
    taken.set(key, block.id);
  });
  return problems;
}

// ---- Editing operations --------------------------------------------------------------

const withBlocks = <D extends GridDoc>(doc: D, blocks: D["blocks"][number][], grid = doc.grid): D => ({ ...doc, grid, blocks });
const findShown = <D extends GridDoc>(doc: D, id: string): D["blocks"][number] | undefined =>
  doc.blocks.find((block) => block.id === id && blockShown(block));
// An item moved to a slot: its line and columns, and h 1.
const place = <B extends GridItem>(block: B, slot: Slot): B => {
  const next = { ...block, y: slot.y, x: slot.x, w: slot.w, h: 1 };
  if (inStack(slot)) return { ...next, at: slot.at, sub: slot.sub };
  delete next.at;
  delete next.sub;
  return next;
};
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

// ---- Code default and new built-ins --------------------------------------------------------

export type CodeBlock = { id: string; h: number };

// A built-in's code height (a <Block>'s h, 8 by default) as a row height:
// 2.5% of the screen height per unit, so the default is a 20% row.
export const codeRow = (h: number) => clampRow(h * 250);

// A page with no saved layout, in edit mode: one row per built-in block in
// code order, each one column wide and as tall as the block's code height.
export function codeDefaultGrid(builtins: CodeBlock[]): Pick<LayoutDoc, "grid" | "blocks"> {
  const rows = builtins.slice(0, MAX_GRID_ROWS);
  return {
    grid: { rows: rows.length ? rows.map((b) => newRow([SHARE_TOTAL], codeRow(b.h))) : [newRow([SHARE_TOTAL], SHARE_TOTAL)] },
    blocks: builtins.map((block, index): LayoutBlock =>
      index < MAX_GRID_ROWS
        ? { kind: "builtin", id: block.id, x: 0, y: index, w: 1, h: 1 }
        : { kind: "builtin", id: block.id, x: 0, y: MAX_GRID_ROWS - 1, w: 1, h: 1, hidden: true },
    ),
  };
}

const trivialGrid = (grid: PageGridSpec) =>
  grid.rows.length === 1 && grid.rows[0].cols.length === 1 && !grid.rows[0].merges.length && !grid.rows[0].stacks.length;

// A saved document against the built-ins the code has now. A built-in added
// since the save (or rendered only after edit mode started) goes into a new
// one-column row as tall as its code height, directly above the row where the
// next built-in in code order sits, or at the bottom. With `codeIds`,
// built-ins the code dropped leave their cell empty; without it they stay
// (absent blocks, FLOW-320 A3).
export function withCodeBlocks(doc: LayoutDoc, builtins: CodeBlock[], codeIds?: readonly string[]): LayoutDoc {
  // Nothing placed yet (a document holding only header or table edits): the code default.
  if (!doc.blocks.length && trivialGrid(doc.grid)) return { ...doc, ...codeDefaultGrid(builtins) };
  let next: LayoutDoc = codeIds
    ? { ...doc, blocks: doc.blocks.filter((block) => block.kind !== "builtin" || codeIds.includes(block.id)) }
    : doc;
  builtins.forEach((block, index) => {
    if (next.blocks.some((b) => b.kind === "builtin" && b.id === block.id)) return;
    const fresh: LayoutBlock = { kind: "builtin", id: block.id, x: 0, y: 0, w: 1, h: 1 };
    if (next.grid.rows.length >= MAX_GRID_ROWS) {
      next = { ...next, blocks: [...next.blocks, { ...fresh, y: next.grid.rows.length - 1, hidden: true }] };
      return;
    }
    const later = builtins
      .slice(index + 1)
      .map((code) => next.blocks.find((b) => b.kind === "builtin" && b.id === code.id && blockShown(b)))
      .find(Boolean);
    const at = later ? later.y : next.grid.rows.length;
    const rows = [...next.grid.rows];
    rows.splice(at, 0, newRow([SHARE_TOTAL], codeRow(block.h)));
    const blocks = next.blocks.map((b) => (!b.removed && b.y >= at ? { ...b, y: b.y + 1 } : b));
    next = { ...next, grid: { rows }, blocks: [...blocks, { ...fresh, y: at }] };
  });
  return next;
}

// ---- Version 4 to version 5 (FLOW-454) -------------------------------------------------------

// Shares of a run of version 4 columns, as a line of their own.
const lineCols = (cols: number[]) => withMinimum(apportion(cols, SHARE_TOTAL));

// A version 4 grid (one set of columns for every row, merged regions that may
// span rows) and what sits on it, as version 5, keeping every element in its
// place and reading order (FLOW-454 AC4):
// - rows no region crosses keep their heights; each takes the version 4
//   columns and its one-row merged areas;
// - rows joined by a region spanning rows become one row, as tall as they were
//   together (at most 200% of the screen height). Its columns split where no
//   region crosses: a run fully covered by one region is one cell holding
//   that region's element; any other run becomes a stack with one sub-row per
//   version 4 row, keeping their heights, columns and merges. An element of a
//   region spanning some but not all of those rows keeps its columns in its
//   first row (a stack can't be split again).
// Hidden and deleted items keep a hint in the same place; removed ones stay
// where they were.
export function convertGridV4<I extends GridItem>(grid: PageGridSpecV4, items: I[]): { grid: PageGridSpec; items: I[] } {
  const regions = grid.regions;
  const bands: [number, number][] = [];
  for (let y = 0; y < grid.rows.length; ) {
    let end = y + 1;
    for (let grew = true; grew; ) {
      grew = false;
      for (const r of regions)
        if (r.y >= y && r.y < end && r.y + r.h > end) {
          end = r.y + r.h;
          grew = true;
        }
    }
    bands.push([y, Math.min(end, grid.rows.length)]);
    y = Math.min(end, grid.rows.length);
  }
  const rows: GridRow[] = [];
  // Where each version 4 rectangle goes: a function per band.
  const mappers: ((r: Rect) => Slot)[] = [];
  bands.forEach(([a, b], band) => {
    const inBand = regions.filter((r) => r.y >= a && r.y < b);
    if (b - a === 1) {
      rows.push({ height: grid.rows[a], cols: [...grid.cols], merges: inBand.map((r) => ({ x: r.x, w: r.w })), stacks: [] });
      mappers.push((r) => {
        const x = Math.min(Math.max(0, r.x), grid.cols.length - 1);
        return { y: band, x, w: Math.max(1, Math.min(r.w, grid.cols.length - x)) };
      });
      return;
    }
    // Column edges no region in the band crosses split the band into runs.
    const edges = [0];
    for (let e = 1; e < grid.cols.length; e++) if (!inBand.some((r) => r.x < e && e < r.x + r.w)) edges.push(e);
    edges.push(grid.cols.length);
    const runs = edges.slice(1).map((end, k) => ({ x: edges[k], w: end - edges[k] }));
    const row: GridRow = {
      height: clampRow(sum(grid.rows.slice(a, b))),
      cols: lineCols(runs.map((run) => sum(grid.cols.slice(run.x, run.x + run.w)))),
      merges: [],
      stacks: [],
    };
    runs.forEach((run, k) => {
      const whole = inBand.some((r) => r.x === run.x && r.w === run.w && r.y === a && r.h === b - a);
      if (whole) return;
      row.stacks.push({
        x: k,
        w: 1,
        rows: grid.rows.slice(a, b).map((height, sub) => ({
          height,
          cols: lineCols(grid.cols.slice(run.x, run.x + run.w)),
          merges: inBand
            .filter((r) => r.y === a + sub && r.x >= run.x && r.x + r.w <= run.x + run.w && r.w >= 2)
            .map((r) => ({ x: r.x - run.x, w: r.w })),
        })),
      });
    });
    rows.push(row);
    mappers.push((r) => {
      const k = Math.max(0, runs.findIndex((run) => covers(run, Math.min(Math.max(0, r.x), grid.cols.length - 1))));
      const run = runs[k];
      if (!row.stacks.some((stack) => stack.x === k)) return { y: band, x: k, w: 1 };
      const x = Math.min(Math.max(0, r.x - run.x), run.w - 1);
      const sub = Math.min(Math.max(0, r.y - a), b - a - 1);
      const w = Math.max(1, Math.min(r.w, run.w - x));
      // Only a merge of the sub-row keeps a width over one column.
      const merged = row.stacks.find((stack) => stack.x === k)!.rows[sub].merges.some((m) => m.x === x && m.w === w);
      return { y: band, at: k, sub, x, w: merged ? w : 1 };
    });
  });
  if (!rows.length) rows.push(newRow());
  const bandOf = (y: number) => Math.max(0, bands.findIndex(([a, b]) => y >= a && y < b));
  const converted = items.map((item) => {
    const clean = { ...item };
    delete clean.at;
    delete clean.sub;
    if (item.removed) return { ...clean, x: 0, y: 0, w: 1, h: 1 };
    const band = bandOf(Math.min(Math.max(0, item.y), Math.max(0, grid.rows.length - 1)));
    return place(clean, mappers[band]?.({ x: item.x, y: item.y, w: item.w, h: item.h }) ?? { y: 0, x: 0, w: 1 });
  });
  return { grid: { rows }, items: converted };
}

// ---- Card grids (FLOW-390) -----------------------------------------------------------

export const boxGridDoc = (boxes: BoxGrid): GridDoc<LayoutBox> => ({ grid: boxes.grid, blocks: boxes.boxes });
export const fromBoxGridDoc = (doc: GridDoc<LayoutBox>): BoxGrid => ({ grid: doc.grid, boxes: doc.blocks });
export const emptyBoxGrid = (): BoxGrid => ({ grid: { rows: [newRow([SHARE_TOTAL], BOX_ROW)] }, boxes: [] });

// The code's default field card (FLOW-390): two equal columns, the fields two
// to a row in order.
export function defaultBoxGrid(fields: string[]): BoxGrid {
  const count = Math.max(1, Math.min(Math.ceil(fields.length / 2), MAX_GRID_ROWS));
  return {
    grid: { rows: Array.from({ length: count }, () => newRow([SHARE_TOTAL / 2, SHARE_TOTAL / 2], BOX_ROW)) },
    boxes: fields.slice(0, MAX_GRID_ROWS * 2).map((field, index): LayoutBox => ({
      id: `field-${index + 1}`, kind: "field", field, x: index % 2, y: Math.floor(index / 2), w: 1, h: 1,
    })),
  };
}

const isV4Grid = (grid: unknown): grid is PageGridSpecV4 => Boolean(grid && typeof grid === "object" && "cols" in grid);
// A card's boxes on their version 5 grid: as saved, or converted from a
// version 4 grid or version 3 pixel boxes.
export function boxGridOf(container: { grid?: PageGridSpec | PageGridSpecV4; boxes: LayoutBox[] }): BoxGrid {
  if (container.grid && !isV4Grid(container.grid)) return { grid: container.grid, boxes: container.boxes };
  const v4: BoxGridV4 = boxGridOfV4(container as BoxGridV4);
  const { grid, items } = convertGridV4(v4.grid, v4.boxes);
  return { grid, boxes: items };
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

type V4Block = LayoutDocV4["blocks"][number];
const blockToV5 = (block: V4Block): LayoutBlock => {
  if (block.kind === "card" && block.card.display.type === "boxes")
    return { ...block, card: { ...block.card, display: { type: "boxes", ...boxGridOf(block.card.display) } } } as LayoutBlock;
  if (block.kind === "builtin" && block.data?.display.type === "boxes")
    return { ...block, data: { ...block.data, display: { type: "boxes", ...boxGridOf(block.data.display) } } } as LayoutBlock;
  return block as LayoutBlock;
};

// A version 4 document as version 5: the page grid and every card grid.
export function convertV4(doc: LayoutDocV4): LayoutDoc {
  const { grid, items } = convertGridV4(doc.grid, doc.blocks);
  return {
    ...doc,
    version: 5,
    grid,
    blocks: items.map(blockToV5),
    fieldBoxes: Object.fromEntries(Object.entries(doc.fieldBoxes).map(([key, value]) => [key, boxGridOf(value)])),
  } as LayoutDoc;
}

// A version 5 document whose cards all have a version 5 grid is returned as it
// is; a card without one (or with an older one) gets it.
function withBoxGrids(doc: LayoutDoc): LayoutDoc {
  const gridded = (container: { grid?: unknown }) => Boolean(container.grid && !isV4Grid(container.grid));
  const displays = doc.blocks.flatMap((block) =>
    block.kind === "card" ? [block.card.display] : block.kind === "builtin" && block.data ? [block.data.display] : []);
  if ([...displays, ...Object.values(doc.fieldBoxes)].every((container) => !("boxes" in container) || gridded(container))) return doc;
  return {
    ...doc,
    blocks: doc.blocks.map((block) => blockToV5(block as V4Block)),
    fieldBoxes: Object.fromEntries(Object.entries(doc.fieldBoxes).map(([key, value]) => [key, gridded(value) ? value : boxGridOf(value)])),
  };
}

// Any saved version as the current one. Idempotent: a version 5 document with
// every card on a grid is returned as it is.
export const asLatest = (doc: StoredLayoutDoc): LayoutDoc => (doc.version === 5 ? withBoxGrids(doc) : convertV4(asV4(doc)));

// ---- Rendering --------------------------------------------------------------------

// The grid view mode draws (FLOW-320 A3): a column of a line, a row or a
// stack's sub-row whose only occupants are absent (not rendered by the code,
// or hidden from the role) collapses; tracks authored empty never do. Returns
// the pruned grid and the present items placed on it. Column shares stay as
// they were (fr units), so the kept ones keep their ratios.
export function viewGrid<I extends GridItem>(grid: PageGridSpec, shown: I[], present: I[]): { grid: PageGridSpec; items: I[] } {
  const presentIds = new Set(present.map((item) => item.id));
  const keepIndex = (count: number, keep: (index: number) => boolean) => Array.from({ length: count }, (_, k) => k).filter(keep);
  const covering = (items: I[], x: number) => items.filter((item) => covers(item, x));
  const decide = (items: I[]) => !items.length || items.some((item) => presentIds.has(item.id));
  const remapSpan = <S extends Span>(span: S, kept: number[]): S | null => {
    const inside = kept.filter((k) => covers(span, k));
    return inside.length ? { ...span, x: kept.indexOf(inside[0]), w: inside.length } : null;
  };
  const pruneLine = (line: GridLine, kept: number[]): GridLine => ({
    height: line.height,
    cols: kept.map((k) => line.cols[k]),
    merges: line.merges.map((m) => remapSpan(m, kept)).filter((m): m is Span => Boolean(m && m.w >= 2)),
  });
  const rows: GridRow[] = [];
  const placed: I[] = [];
  grid.rows.forEach((row, y) => {
    const inRow = shown.filter((item) => item.y === y);
    if (!decide(inRow)) return;
    const newY = rows.length;
    const rowLevel = inRow.filter((item) => !inStack(item));
    const keptCols = keepIndex(row.cols.length, (x) => {
      const stack = row.stacks.find((s) => covers(s, x));
      return decide(stack ? inRow.filter((item) => inStack(item) && item.at === stack.x) : covering(rowLevel, x));
    });
    const stacks: GridStack[] = [];
    for (const stack of row.stacks) {
      const host = remapSpan(stack, keptCols);
      if (!host) continue;
      const inStackItems = inRow.filter((item) => inStack(item) && item.at === stack.x);
      const subs: GridLine[] = [];
      stack.rows.forEach((line, sub) => {
        const inLine = inStackItems.filter((item) => item.sub === sub);
        if (!decide(inLine)) return;
        const keptSub = keepIndex(line.cols.length, (x) => decide(covering(inLine, x)));
        const newSub = subs.length;
        subs.push(pruneLine(line, keptSub));
        for (const item of inLine.filter((i) => presentIds.has(i.id))) {
          const span = remapSpan(item, keptSub);
          if (span) placed.push({ ...item, ...span, y: newY, at: host.x, sub: newSub });
        }
      });
      if (subs.length) stacks.push({ ...host, rows: subs });
    }
    rows.push({ ...pruneLine(row, keptCols), stacks });
    for (const item of rowLevel.filter((i) => presentIds.has(i.id))) {
      const span = remapSpan(item, keptCols);
      if (span) placed.push({ ...item, ...span, y: newY });
    }
  });
  return { grid: { rows }, items: placed.sort((a, b) => slotOrder(slotOf(a), slotOf(b))) };
}

// A line's pixel height (FLOW-357): exactly its share of the screen height.
export const rowPixels = (rows: number[], screen: number): number[] => rows.map((row) => (row * screen) / SHARE_TOTAL);
export const linePixels = (line: GridLine, screen: number) => (line.height * screen) / SHARE_TOTAL;
// View mode (FLOW-422): a line collapses when every element in it, and every
// element of its stacks, is folded. A line with nothing in it keeps its space.
export function lineFolded(items: (GridItem & { id: string })[], ref: LineRef, folded: ReadonlySet<string>): boolean {
  const inside = inStack(ref) ? items.filter((item) => sameLine(item, ref)) : items.filter((item) => item.y === ref.y);
  return inside.length > 0 && inside.every((item) => folded.has(item.id));
}
// Each column's pixel size: (usable width − gaps) × share.
export function trackPixels(size: number, shares: number[], gap: number): number[] {
  const free = Math.max(0, size - gap * (shares.length - 1));
  const total = sum(shares) || 1;
  return shares.map((share) => (free * share) / total);
}
// CSS grid columns for shares: fr units with a zero minimum, so content never
// stretches a column.
export const gridTemplate = (shares: number[]) => shares.map((share) => `minmax(0, ${share}fr)`).join(" ");
// Where a column starts inside its line, as CSS (a fraction of the line's
// width less its gaps, plus the gaps before it): guides and dividers sit
// there without measuring anything.
export function columnEdge(shares: number[], index: number, gap: number) {
  const total = sum(shares) || 1;
  const before = sum(shares.slice(0, index)) / total;
  return `calc((100% - ${gap * (shares.length - 1)}px) * ${before} + ${gap * index}px)`;
}

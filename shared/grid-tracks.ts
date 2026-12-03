// Track math for page and card grids (FLOW-319, rows FLOW-357): column shares
// in basis points of the width (1% = 100, exactly 10000 in all), row heights
// in basis points of the screen height (5% to 200%, no total). Pure functions
// on arrays of numbers; shared/page-grid.ts applies them to a grid's lines
// (FLOW-454) and shared/page-grid-v4.ts to saved version 1 to 4 grids.

export const SHARE_TOTAL = 10000;
export const MIN_SHARE = 100;
export const MAX_GRID_COLUMNS = 12;
export const MAX_GRID_ROWS = 40;
// A row's height in basis points of the screen height (FLOW-357).
export const MIN_ROW = 500;
export const MAX_ROW = 20000;
// A new row: 20% of the screen height.
export const NEW_ROW = 2000;
// Rows move in steps of 0.1%.
export const ROW_STEP = 10;

export type Axis = "cols" | "rows";
export type TrackRefusal = { ok: false; reason: string };
export type SharesResult = { ok: true; shares: number[] } | TrackRefusal;

const refuse = (reason: string): TrackRefusal => ({ ok: false, reason });
export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export const trackNoun = (axis: Axis) => (axis === "cols" ? "column" : "row");
export const trackName = (axis: Axis, index: number) => `${axis === "cols" ? "Column" : "Row"} ${index + 1}`;

// Splits `total` across `weights` proportionally in steps of `unit`; the rounding
// residue goes to the largest remainders, ties to the earlier track. Integer
// arithmetic throughout, so the result always totals exactly `total`.
export function apportion(weights: number[], total: number, unit = 1): number[] {
  if (!weights.length) return [];
  const steps = Math.round(total / unit);
  const base = sum(weights) > 0 ? weights : weights.map(() => 1);
  const whole = sum(base);
  const floors = base.map((weight) => Math.floor((weight * steps) / whole));
  const order = base
    .map((weight, index) => ({ index, rest: weight * steps - floors[index] * whole }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  // Flooring leaves fewer steps than there are tracks to hand out.
  for (let left = steps - sum(floors), k = 0; left > 0; left--, k++) floors[order[k % order.length].index] += 1;
  return floors.map((count) => count * unit);
}

// Raises tracks under 1% to 1%, taking the difference from the others
// proportionally (conversion of very thin v1 rows).
export function withMinimum(shares: number[]): number[] {
  const fixed = new Set<number>();
  let next = shares;
  for (;;) {
    const low = next.findIndex((share, index) => share < MIN_SHARE && !fixed.has(index));
    if (low === -1) return next;
    for (const [index, share] of next.entries()) if (share < MIN_SHARE) fixed.add(index);
    const free = next.map((_, index) => index).filter((index) => !fixed.has(index));
    const spread = apportion(free.map((index) => shares[index]), SHARE_TOTAL - MIN_SHARE * fixed.size);
    next = next.map((_, index) => (fixed.has(index) ? MIN_SHARE : spread[free.indexOf(index)]));
  }
}

// A row's height within its limits, to the 0.1% step (FLOW-357); resizing a
// row changes only that row.
export const clampRow = (value: number) => Math.min(MAX_ROW, Math.max(MIN_ROW, Math.round(value / ROW_STEP) * ROW_STEP));
export function resizeRow(rows: number[], index: number, value: number): number[] {
  const next = [...rows];
  next[index] = clampRow(value);
  return next;
}

// Dragging the divider after column `index`: only it and the next column
// change, their combined share stays, and neither goes under 1%.
export function dragDivider(shares: number[], index: number, first: number): number[] {
  const pair = shares[index] + shares[index + 1];
  const value = Math.min(pair - MIN_SHARE, Math.max(MIN_SHARE, Math.round(first)));
  const next = [...shares];
  next[index] = value;
  next[index + 1] = pair - value;
  return next;
}

// An exact size for one track. A row takes it alone, between 5% and 200% of
// the screen height (FLOW-357). A column's share: the others scale
// proportionally to absorb the difference, to the nearest 0.1% when that totals
// exactly (so 30% of three equal columns gives 30/35/35), else to the basis
// point.
export function setShare(shares: number[], index: number, value: number, axis: Axis = "rows"): SharesResult {
  const target = Math.round(value);
  const name = trackName(axis, index);
  if (axis === "rows") {
    if (target < MIN_ROW) return refuse(`${name} can't be under ${MIN_ROW / 100}% of the screen height.`);
    if (target > MAX_ROW) return refuse(`${name} can't be over ${MAX_ROW / 100}% of the screen height.`);
    const next = [...shares];
    next[index] = target;
    return { ok: true, shares: next };
  }
  if (shares.length === 1)
    return target === SHARE_TOTAL ? { ok: true, shares: [SHARE_TOTAL] } : refuse(`A single ${trackNoun(axis)} is always 100%.`);
  if (target < MIN_SHARE) return refuse(`${name} can't be smaller than 1%.`);
  const rest = SHARE_TOTAL - target;
  const others = shares.filter((_, k) => k !== index);
  if (rest < MIN_SHARE * others.length) return refuse(`That leaves less than 1% for another ${trackNoun(axis)}.`);
  let scaled = apportion(others, rest, rest % 10 === 0 ? 10 : 1);
  if (scaled.some((share) => share < MIN_SHARE)) scaled = apportion(others, rest);
  const small = scaled.findIndex((share) => share < MIN_SHARE);
  if (small !== -1) {
    const original = small < index ? small : small + 1;
    return refuse(`That would make ${trackName(axis, original)} smaller than 1%.`);
  }
  const next = [...scaled];
  next.splice(index, 0, target);
  return { ok: true, shares: next };
}

// A new row at position `at` is 20% of the screen height and leaves the others
// alone (FLOW-357). A new column gets 1/(n+1); the others shrink proportionally.
export function insertShare(shares: number[], at: number, axis: Axis = "rows"): SharesResult {
  const max = axis === "cols" ? MAX_GRID_COLUMNS : MAX_GRID_ROWS;
  if (shares.length >= max) return refuse(`A page grid holds at most ${max} ${trackNoun(axis)}s.`);
  if (axis === "rows") return { ok: true, shares: [...shares.slice(0, at), NEW_ROW, ...shares.slice(at)] };
  const weights = shares.map((share) => share * shares.length);
  weights.splice(at, 0, SHARE_TOTAL);
  const next = apportion(weights, SHARE_TOTAL);
  if (next.some((share) => share < MIN_SHARE))
    return refuse(`There isn't room for another ${trackNoun(axis)}: a ${trackNoun(axis)} would go under 1%.`);
  return { ok: true, shares: next };
}

// A removed row leaves the others alone (FLOW-357); a removed column's share
// goes to the others proportionally.
export function removeShare(shares: number[], at: number, axis: Axis = "rows"): SharesResult {
  if (shares.length === 1) return refuse(`A page grid keeps at least one ${trackNoun(axis)}.`);
  if (axis === "rows") return { ok: true, shares: shares.filter((_, k) => k !== at) };
  return { ok: true, shares: apportion(shares.filter((_, k) => k !== at), SHARE_TOTAL) };
}

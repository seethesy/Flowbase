import { expect, type Locator, type Page } from "@playwright/test";
import type { LayoutBlock, LayoutDoc } from "../../../shared/layout";

// Page grid (FLOW-319 to 322) helpers for the specs in this folder: seeding a
// layout through the real API, entering and saving live edit, and measuring a
// grid's tracks and boxes.

export const GAP = 12;

// A version 4 document (FLOW-357, FLOW-390): column shares and row heights (%
// of the screen height) in basis points, blocks in track coordinates.
export const gridDoc = (
  cols: number[],
  rows: number[],
  blocks: LayoutBlock[],
  regions: LayoutDoc["grid"]["regions"] = [],
): LayoutDoc => ({ version: 4, grid: { cols, rows, regions }, blocks, tables: {}, fieldBoxes: {} });
export const builtin = (id: string, x: number, y: number, w = 1, h = 1, extra: Partial<LayoutBlock> = {}) =>
  ({ kind: "builtin", id, x, y, w, h, ...extra }) as LayoutBlock;

// PUT /api/layout/:pageKey as the signed-in browser user.
export async function putLayout(page: Page, pageKey: string, layout: unknown) {
  return page.evaluate(
    async ({ pageKey, layout }) => {
      const token = JSON.parse(localStorage.getItem("sb-test-auth-token") ?? "{}").access_token as string;
      const response = await fetch(`/api/layout/${pageKey}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(layout),
      });
      return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
    },
    { pageKey, layout },
  );
}

export const edit = (page: Page) => page.getByRole("button", { name: "Edit screen text" }).click();
export async function save(page: Page) {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
}
export const toolbar = (page: Page, pageKey: string) => page.locator(`[data-page-layout="${pageKey}"] > [role="toolbar"]`);
// Applies the edit the toolbar previews.
export async function apply(page: Page, pageKey: string) {
  await toolbar(page, pageKey).getByRole("button", { name: "Apply", exact: true }).click();
}

// The grid element: the frame in edit mode, the grid itself in view mode.
export const viewGrid = (page: Page, pageKey: string) => page.locator(`.page-grid[data-page-layout="${pageKey}"]`);
export const editGrid = (page: Page, pageKey: string) => page.locator(`[data-page-layout="${pageKey}"] > .page-grid-frame`);
export const viewBlock = (page: Page, pageKey: string, id: string) => page.locator(`.page-grid[data-page-layout="${pageKey}"] > [data-block-id="${id}"]`);
export const editBlock = (page: Page, pageKey: string, id: string) => editGrid(page, pageKey).locator(`> [data-block-id="${id}"]`);
// A block in edit mode by its name (its frame's label starts "<name>, row").
export const namedBlock = (page: Page, pageKey: string, name: string) =>
  editGrid(page, pageKey)
    .locator("> [data-block-id]")
    .and(page.getByLabel(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, rows? \\d`)));
// Adds a column right of column 1 (every block, in column 1, is then half
// width) and moves the block down a row with the keyboard (FLOW-321).
export async function halfWidthAndDown(page: Page, pageKey: string, name: string) {
  const root = page.locator(`[data-page-layout="${pageKey}"]`);
  await editGrid(page, pageKey).locator("> .layout-grid-guides").getByRole("button", { name: "Add column right of column 1", exact: true }).click();
  await root.locator("> [role=toolbar]").getByRole("button", { name: "Apply", exact: true }).click();
  const item = namedBlock(page, pageKey, name);
  await item.press("Enter");
  await item.press("ArrowDown");
  await item.press("Enter");
}

// Boxes are in page coordinates, so a grid taller than the viewport measures
// the same however far the page has scrolled.
export type Box = { x: number; y: number; width: number; height: number };
// The grid's box and its resolved track sizes in px.
export async function measure(grid: Locator) {
  await grid.scrollIntoViewIfNeeded();
  return grid.evaluate((element) => {
    const style = getComputedStyle(element);
    const px = (value: string) => value.split(" ").filter(Boolean).map((part) => parseFloat(part));
    const box = element.getBoundingClientRect();
    return {
      box: { x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height },
      cols: px(style.gridTemplateColumns),
      rows: px(style.gridTemplateRows),
    };
  });
}
// A rectangle of tracks as a box, from a grid's measure.
export function cellBox(grid: Awaited<ReturnType<typeof measure>>, r: { x: number; y: number; w: number; h: number }): Box {
  const offset = (sizes: number[], index: number) => sizes.slice(0, index).reduce((a, b) => a + b, 0) + GAP * index;
  const size = (sizes: number[], from: number, count: number) => sizes.slice(from, from + count).reduce((a, b) => a + b, 0) + GAP * (count - 1);
  return {
    x: grid.box.x + offset(grid.cols, r.x),
    y: grid.box.y + offset(grid.rows, r.y),
    width: size(grid.cols, r.x, r.w),
    height: size(grid.rows, r.y, r.h),
  };
}
export async function boxOf(locator: Locator): Promise<Box> {
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height };
  });
}
// A page-coordinate box's centre in the viewport, for the mouse.
export async function centre(page: Page, box: Box) {
  const [x, y] = await page.evaluate(() => [window.scrollX, window.scrollY]);
  return { x: box.x + box.width / 2 - x, y: box.y + box.height / 2 - y };
}
// The grid's own boundaries (a table's column handles are separators too).
export const dividers = (grid: Locator) => grid.locator("> .layout-grid-guides > .layout-divider");
// Two boxes within 1px on every edge.
export function expectSameBox(actual: Box, expected: Box, label: string) {
  for (const key of ["x", "y", "width", "height"] as const)
    expect(Math.abs(actual[key] - expected[key]), `${label} ${key}: ${actual[key]} vs ${expected[key]}`).toBeLessThanOrEqual(1);
}
// A view-mode block in its cell or merged area (FLOW-389): its left, top and
// width are the cell's; it is its rows' set height at least (`setHeight`) and
// grows only for its own content, so a row grown by a neighbour leaves it
// shorter than the cell.
export function expectInCell(actual: Box, cell: Box, label: string, setHeight = 0) {
  expectSameBox({ ...actual, height: cell.height }, cell, label);
  expect(actual.height, `${label} height ${actual.height} within ${cell.height}`).toBeLessThanOrEqual(cell.height + 1);
  expect(actual.height, `${label} height ${actual.height} at least ${setHeight}`).toBeGreaterThanOrEqual(setHeight - 1);
}
// The screen height rows are a percentage of (FLOW-357): the window's height
// less the app header.
export async function screenHeight(page: Page) {
  // The app shell (and its header) must be on screen first.
  await expect(page.locator(".top-header")).toBeVisible();
  return page.evaluate(() => window.innerHeight - (document.querySelector<HTMLElement>(".top-header")?.offsetHeight ?? 0));
}
// Each row within 1px of its percentage of the screen height.
export function expectRowHeights(rows: number[], percents: number[], screen: number, label = "") {
  expect(rows, label).toHaveLength(percents.length);
  percents.forEach((percent, index) =>
    expect(Math.abs(rows[index] - (screen * percent) / 100), `${label} row ${index + 1}: ${rows[index]}px`).toBeLessThanOrEqual(1));
}
// View mode (FLOW-368): each row is at least its percentage of the screen height;
// it grows to fit a card that doesn't fit.
export function expectRowsAtLeast(rows: number[], percents: number[], screen: number, label = "") {
  expect(rows, label).toHaveLength(percents.length);
  percents.forEach((percent, index) =>
    expect(rows[index], `${label} row ${index + 1}: ${rows[index]}px`).toBeGreaterThanOrEqual((screen * percent) / 100 - 1));
}
// Two boxes in the same columns (x and width within 1px): view and edit agree on
// columns; a view row may have grown (FLOW-368).
export function expectSameColumns(actual: Box, expected: Box, label: string) {
  for (const key of ["x", "width"] as const)
    expect(Math.abs(actual[key] - expected[key]), `${label} ${key}: ${actual[key]} vs ${expected[key]}`).toBeLessThanOrEqual(1);
}
// The main area's content width: what a full-width page grid spans (FLOW-358).
export async function contentWidth(page: Page) {
  return page.locator("main#main-content").evaluate((main) => {
    const style = getComputedStyle(main);
    return main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
}
// A track's share of the tracks' total size (gaps excluded).
export const share = (sizes: number[], index: number) => sizes[index] / sizes.reduce((a, b) => a + b, 0);

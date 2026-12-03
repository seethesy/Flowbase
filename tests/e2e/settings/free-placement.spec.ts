import { eq } from "drizzle-orm";
import type { Locator } from "@playwright/test";
import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { browserDb } from "../database";
import { uiLayout } from "../../../worker/db/schema";
import type { LayoutDoc } from "../../../shared/layout";
import { builtin, namedBlock, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { editorBar, inspectorTab, saveAndExit, select, startEditing, tool } from "../live-edit";

// FLOW-462 on the real Worker and database: free (unsnapped) placement of
// elements inside their cell. An element set to Free sits at a % position and
// size inside its cell, several may share a cell and overlap, Bring forward /
// Send back order them, pink guides catch on lined-up edges (Alt turns that
// off), the arrow keys nudge, and Snap to grid puts one element back.

const KEY = "inventory.bar";
const PATH = "/#/inventory/bar";
const stored = async () =>
  browserDb(async (db) => (await db.select().from(uiLayout).where(eq(uiLayout.pageKey, KEY)))[0]?.layout as LayoutDoc | undefined);
const status = (page: Page) => editorBar(page).getByRole("status");
const frame = (page: Page, id: string) => page.locator(`[data-grid-key="page:${KEY}"][data-item-id="${id}"]`);
const box = async (locator: Locator) => (await locator.boundingBox())!;
// A free element is dragged by its name tag at the frame's top right: clear of
// the card's own controls and of the corner handle.
const grab = (frame: { x: number; y: number; width: number }) => ({ x: frame.x + frame.width - 22, y: frame.y + 4 });

// Filters alone on row 1 (40% of the screen), List alone on row 2.
async function seed(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH);
  expect((await putLayout(page, KEY, rowsDoc([row([10000], 4000), row([10000], 3000)], [builtin("filters", 0, 0), builtin("list", 0, 1)]))).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, KEY, "list")).toBeVisible();
}
async function setFree(page: Page, name: string, free: boolean) {
  await select(page, namedBlock(page, KEY, name), name);
  // Placement sits on the inspector's Layout tab (FLOW-459).
  const layout = await inspectorTab(page, "Layout");
  await layout.getByRole("group", { name: "Placement" }).getByRole("button", { name: free ? "Free" : "Snap to grid", exact: true }).click();
}
// Drag with the mouse from a point by (dx, dy) pixels, in small steps.
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
}
// Filters and List both free in row 1's cell: List the left half of the
// cell's width and height, a quarter of the way across, in front.
async function overlap(page: Page) {
  await seed(page);
  await startEditing(page);
  await setFree(page, "Filters", true);
  await expect(status(page)).toContainText("Filters is placed freely in row 1, column 1");
  await setFree(page, "List", true);
  // List goes up into Filters' cell, by keyboard; it keeps its place there.
  await namedBlock(page, KEY, "List").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(namedBlock(page, KEY, "List")).toHaveAttribute("aria-label", /^List, row 1, column 1/);
  // Half the cell each way, from the lower right handle (the guides catch the centre).
  await select(page, frame(page, "list"), "List");
  const area = await box(page.locator(`[data-grid-key="page:${KEY}"][data-free-area="0:0"]`));
  const handle = await box(frame(page, "list").locator('[data-handle="se"]'));
  await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, -area.width / 2, -area.height / 2);
  await page.mouse.up();
  await expect(status(page)).toHaveText("List is 50% wide and 50% tall in its cell.");
  // A quarter of the way across: its centre catches the cell's centre line.
  const list = await box(frame(page, "list"));
  await drag(page, grab(list), area.width / 4, 0);
  await page.mouse.up();
  await expect(status(page)).toHaveText("List is at 25% across, 0% down of its cell.");
  return area;
}

test("a free element overlapping another in one cell saves and renders at the same % place on desktop and phone (AC1)", async ({ page, browser }) => {
  await overlap(page);
  await saveAndExit(page);
  const doc = await stored();
  expect(doc?.blocks.find((block) => block.id === "list")).toMatchObject({ y: 0, x: 0, free: { x: 2500, y: 0, w: 5000, h: 5000 } });
  expect(doc?.blocks.find((block) => block.id === "filters")).toMatchObject({ y: 0, x: 0, free: { x: 0, y: 0, w: 10000, h: 10000 } });

  const ratios = async (p: Page) => {
    const cell = await box(p.locator(`.page-grid[data-page-layout="${KEY}"] [data-free-area="0:0"]`));
    const list = await box(p.locator(`.page-grid[data-page-layout="${KEY}"] [data-free-area="0:0"] > [data-block-id="list"]`));
    return { left: (list.x - cell.x) / cell.width, top: (list.y - cell.y) / cell.height, width: list.width / cell.width, height: list.height / cell.height };
  };
  const desktop = await ratios(page);
  expect(desktop.left).toBeCloseTo(0.25, 2);
  expect(desktop.width).toBeCloseTo(0.5, 2);
  expect(desktop.height).toBeCloseTo(0.5, 2);
  // Every viewer, phone width included, sees the same percentages.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await mockBrowserAuth(phone);
  await phone.goto(PATH);
  await expect(phone.locator(`.page-grid[data-page-layout="${KEY}"] [data-block-id="list"]`)).toBeVisible();
  const onPhone = await ratios(phone);
  for (const key of ["left", "top", "width", "height"] as const) expect(onPhone[key], key).toBeCloseTo(desktop[key], 2);
  await context.close();
});

test("Bring forward and Send back order overlapping free elements (AC2)", async ({ page }) => {
  await overlap(page);
  const z = async (id: string) => Number(await frame(page, id).evaluate((element) => getComputedStyle(element).zIndex));
  // List came in last, so it is in front.
  expect(await z("list")).toBeGreaterThan(await z("filters"));
  await (await tool(page, "List", "Send List back")).click();
  await expect(status(page)).toHaveText("List is behind Filters.");
  expect(await z("list")).toBeLessThan(await z("filters"));
  // Behind Filters now, List is still selected: its mini toolbar sits above the cell.
  await page.getByRole("toolbar", { name: "List tools" }).getByRole("button", { name: "Bring List forward" }).click();
  await expect(status(page)).toHaveText("List is in front of Filters.");
  expect(await z("list")).toBeGreaterThan(await z("filters"));
  // The inspector's Layout tab has the same two buttons.
  const layout = await inspectorTab(page, "Layout");
  await expect(layout.getByRole("button", { name: "Bring forward" })).toBeVisible();
  await expect(layout.getByRole("button", { name: "Send back" })).toBeVisible();
});

test("pink guides show when edges line up, and Alt turns the catch off (AC3)", async ({ page }) => {
  const area = await overlap(page);
  const guides = page.locator(".layout-free-guide.is-x");
  // List's left edge 2px from the cell's left edge (Filters' left edge too): a guide, and it catches.
  // From the name tag, clear of the card's controls, links and the handles.
  const from = grab(await box(frame(page, "list")));
  await drag(page, from, -(area.width / 4) + 2, 0);
  await expect(status(page)).toContainText("Moving List inside its cell");
  await expect(guides.first()).toBeVisible();
  await expect(guides.first()).toHaveCSS("background-color", "rgb(236, 72, 153)");
  // Alt held: no guide, no catch.
  await page.keyboard.down("Alt");
  await page.mouse.move(from.x - area.width / 4 + 3, from.y, { steps: 2 });
  await expect(guides).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(status(page)).not.toHaveText("List is at 0% across, 0% down of its cell.");
  const left = Number((await frame(page, "list").evaluate((element) => element.style.left)).replace("%", ""));
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThan(1);
});

test("the arrow keys nudge a free element by 0.5%, Shift+arrow by 5% (AC4)", async ({ page }) => {
  await overlap(page);
  const list = frame(page, "list");
  const place = async () => list.evaluate((element) => ({ left: parseFloat(element.style.left), top: parseFloat(element.style.top) }));
  await list.focus();
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText("List is at 25.5% across, 0% down of its cell.");
  expect(await place()).toEqual({ left: 25.5, top: 0 });
  await page.keyboard.press("Shift+ArrowDown");
  await expect(status(page)).toHaveText("List is at 25.5% across, 5% down of its cell.");
  expect(await place()).toEqual({ left: 25.5, top: 5 });
  await page.keyboard.press("ArrowLeft");
  expect(await place()).toEqual({ left: 25, top: 5 });
});

test("Snap to grid is refused while the cell holds other free elements, then puts back one snapped element (AC5)", async ({ page }) => {
  await overlap(page);
  await setFree(page, "List", false);
  await expect(status(page)).toHaveText("Row 1, column 1 also holds Filters: a snapped element fills its cell alone. Move it out first.");
  // Filters goes down to the empty row 2; List alone snaps back and fills its cell.
  await namedBlock(page, KEY, "Filters").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(namedBlock(page, KEY, "Filters")).toHaveAttribute("aria-label", /^Filters, row 2, column 1/);
  await setFree(page, "List", false);
  await expect(status(page)).toHaveText("List snaps to the grid again and fills row 1, column 1.");
  await expect(frame(page, "list")).not.toHaveAttribute("data-free", "true");
  await expect(page.locator(`[data-grid-key="page:${KEY}"][data-free-area="0:0"]`)).toHaveCount(0);
  await saveAndExit(page);
  const doc = await stored();
  expect(doc?.blocks.find((block) => block.id === "list")?.free).toBeUndefined();
  expect(doc?.blocks.find((block) => block.id === "filters")).toMatchObject({ y: 1, free: { x: 0, y: 0, w: 10000, h: 10000 } });
});

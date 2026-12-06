import { eq } from "drizzle-orm";
import { test, expect, type Page } from "../auth-fixture";
import { browserDb } from "../database";
import { uiLayout } from "../../../worker/db/schema";
import type { LayoutDoc } from "../../../shared/layout";
import { choose } from "../dropdown";
import { builtin, dragPoint, editBlock, editGrid, namedBlock, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { cancelEditing, editorBar, editPage, inspectorTab, openPanel, saveAndExit, select, startEditing } from "../live-edit";

// On the real Worker and database:
// FLOW-482: the header's Edit page button is a round pencil, named "Edit page".
// FLOW-486: live edit folds the sidebar, the open panel and the inspector
// share one resizable dock as tabs, and Ctrl+\ (or Hide panels) hides them.
// FLOW-490: the page keeps the width staff see and is scaled to fit (Fit,
// 100%, − and +, Ctrl+scroll, Ctrl+0); edits land the same at any zoom.
// FLOW-536: each edit session opens in the default view; nothing is kept.

const KEY = "inventory.photos";
const PATH = "/#/inventory/photos";
const stored = async () =>
  browserDb(async (db) => (await db.select().from(uiLayout).where(eq(uiLayout.pageKey, KEY)))[0]?.layout as LayoutDoc | undefined);
const dock = (page: Page) => page.getByRole("region", { name: "Editor dock" });
const dockTabs = (page: Page) => dock(page).getByRole("tablist", { name: "Dock tabs" });
const zoom = (page: Page) => editorBar(page).getByRole("group", { name: "Zoom" });
const level = (page: Page) => zoom(page).getByLabel("Zoom level");
const status = (page: Page) => editorBar(page).getByRole("status");
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

// Filters and List side by side in one row (270 px, FLOW-528).
async function seed(page: Page, doc = rowsDoc([row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("gallery", 1, 0)])) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(PATH);
  expect((await putLayout(page, KEY, doc)).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, KEY, "gallery")).toBeVisible();
}
// An edit session at this zoom (FLOW-536: it lasts only for the session).
async function editAtZoom(page: Page, percent: number) {
  await startEditing(page);
  await zoom(page).getByRole("button", { name: "100%" }).click();
  const step = percent < 100 ? "Zoom out" : "Zoom in";
  for (let at = 100; at !== percent; at += percent < 100 ? -10 : 10) await zoom(page).getByRole("button", { name: step }).click();
  await expect(level(page)).toHaveText(`${percent}%`);
}

test("FLOW-482 AC1–AC4: a round pencil named Edit page opens the editor, at desktop and phone widths", async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto(PATH);
    const button = editPage(page);
    await expect(button).toBeVisible();
    await expect(button).toHaveText("");
    await expect(button).toHaveAttribute("title", "Edit page");
    const { width, height } = (await button.boundingBox())!;
    expect(Math.abs(width - height), `${viewport.width}px: ${width}×${height}`).toBeLessThanOrEqual(1);
    expect(width).toBeLessThanOrEqual(40);
    // Nothing spills out of the circle.
    expect(await button.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await startEditing(page);
    await cancelEditing(page);
  }
});

// FLOW-538 replaces FLOW-486's folded sidebar: no sidebar at all while editing.
test("FLOW-538 AC1 (was FLOW-486 AC1, AC2): editing hides the sidebar and leaves at least 780 px for the page; Cancel and Save bring it back", async ({ page }) => {
  await seed(page);
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(sidebar).toBeVisible();
  await startEditing(page);
  await expect(sidebar).toHaveCount(0);
  await openPanel(page, "Words");
  expect((await box(page, "main#main-content")).width).toBeGreaterThanOrEqual(780);
  await cancelEditing(page);
  await expect(sidebar).toBeVisible();
  await startEditing(page);
  await expect(sidebar).toHaveCount(0);
  await namedBlock(page, KEY, "Photo filters").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await saveAndExit(page);
  await expect(sidebar).toBeVisible();
});

test("FLOW-486 AC3: a panel and the inspector are tabs of one dock; selecting shows Inspector, Esc goes back", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  const words = await openPanel(page, "Words");
  await expect(dockTabs(page).getByRole("tab", { name: "Words" })).toHaveAttribute("aria-selected", "true");
  await select(page, namedBlock(page, KEY, "Photo gallery"), "Photo gallery");
  await expect(dockTabs(page).getByRole("tab", { name: "Inspector" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("complementary", { name: "Inspector" }).getByRole("tab", { name: "Layout" })).toBeVisible();
  await expect(words).toBeHidden();
  await expect(page.locator(".editor-dock")).toHaveCount(1);
  // Esc selects the card's row: nothing to inspect, so the Words tab is back.
  await page.keyboard.press("Escape");
  await expect(dockTabs(page).getByRole("tab", { name: "Words" })).toHaveAttribute("aria-selected", "true");
  await expect(words).toBeVisible();
  await expect(page.locator(".editor-dock")).toHaveCount(1);
});

test("FLOW-486 AC4: dragging the dock's edge resizes it within 240–480 px for the session", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  const edge = page.getByRole("separator", { name: "Resize dock" });
  const start = (await edge.boundingBox())!;
  // Hovering first checks nothing covers the edge there.
  await edge.hover({ position: { x: start.width / 2, y: 200 } });
  const x = start.x + start.width / 2;
  await page.mouse.down();
  await page.mouse.move(x - 50, start.y + 200, { steps: 4 });
  await expect(edge).toHaveAttribute("aria-valuenow", "370");
  await page.mouse.move(x - 100, start.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", "420");
  expect(Math.abs((await dock(page).boundingBox())!.width - 420)).toBeLessThanOrEqual(1);
  // Past the limit, it stops at 480.
  const wide = (await edge.boundingBox())!;
  await edge.hover({ position: { x: wide.width / 2, y: 200 } });
  await page.mouse.down();
  await page.mouse.move(wide.x - 300, wide.y + 200, { steps: 8 });
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", "480");
  expect(Math.abs((await dock(page).boundingBox())!.width - 480)).toBeLessThanOrEqual(1);
  // FLOW-536: the next session opens at the default width.
  await cancelEditing(page);
  await startEditing(page);
  await expect(edge).toHaveAttribute("aria-valuenow", "320");
});

test("FLOW-486 AC5: Ctrl+\\ and Hide panels hide the dock and floating panels; the selection still works", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  const words = await openPanel(page, "Words");
  await words.getByRole("button", { name: "Float Words panel" }).click();
  await expect(dock(page)).toBeVisible();
  await page.keyboard.press("Control+Backslash");
  await expect(dock(page)).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Words panel" })).toHaveCount(0);
  // The mini toolbar still shows for a selection.
  await select(page, namedBlock(page, KEY, "Photo gallery"), "Photo gallery");
  await page.keyboard.press("Control+Backslash");
  await expect(dock(page)).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Words panel" })).toBeVisible();
  const hide = editorBar(page).getByRole("button", { name: "Hide panels" });
  await hide.click();
  await expect(dock(page)).toHaveCount(0);
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await hide.click();
  await expect(dock(page)).toBeVisible();
});

test("FLOW-539 AC4 (was FLOW-486 AC6): the editor has no Menu panel; who sees each heading is set in Settings › Navigation", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  await expect(page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Menu", exact: true })).toHaveCount(0);
  await cancelEditing(page);
  await page.goto("/#/settings?view=navigation");
  const tree = page.getByRole("list", { name: "Sidebar headings" });
  await tree.getByRole("button", { name: "Visible to: Sales", exact: true }).click();
  await expect(tree.getByRole("group", { name: "Visible to Sales" })).toBeVisible();
});

test("FLOW-490 AC1: at Fit, cards side by side outside live edit stay side by side, at the width staff see", async ({ page }) => {
  await seed(page);
  const width = await page.locator(".page-zoom").evaluate((element) => (element as HTMLElement).offsetWidth);
  const [filters, list] = [(await viewBlock(page, KEY, "filters").boundingBox())!, (await viewBlock(page, KEY, "gallery").boundingBox())!];
  expect(Math.abs(filters.y - list.y)).toBeLessThanOrEqual(1);
  await startEditing(page);
  await expect(zoom(page).getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
  // Laid out at the same width, drawn smaller to fit beside the rail and dock.
  expect(Math.abs((await page.locator(".page-zoom").evaluate((element) => (element as HTMLElement).offsetWidth)) - width)).toBeLessThanOrEqual(1);
  const [a, b] = [(await editBlock(page, KEY, "filters").boundingBox())!, (await editBlock(page, KEY, "gallery").boundingBox())!];
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  expect(b.x).toBeGreaterThan(a.x + a.width - 1);
  const area = (await page.locator("main#main-content").boundingBox())!;
  const grid = (await editGrid(page, KEY).boundingBox())!;
  expect(grid.x + grid.width).toBeLessThanOrEqual(area.x + area.width + 1);
  expect(Number((await level(page).textContent())?.replace("%", ""))).toBeLessThan(100);
});

test("FLOW-490 AC2: Fit, 100%, − and +, Ctrl+scroll and Ctrl+0 change the zoom for the session", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  await zoom(page).getByRole("button", { name: "100%" }).click();
  await expect(level(page)).toHaveText("100%");
  await zoom(page).getByRole("button", { name: "Zoom out" }).click();
  await expect(level(page)).toHaveText("90%");
  await zoom(page).getByRole("button", { name: "Zoom in" }).click();
  await zoom(page).getByRole("button", { name: "Zoom in" }).click();
  await expect(level(page)).toHaveText("110%");
  const grid = (await editGrid(page, KEY).boundingBox())!;
  await page.mouse.move(grid.x + 40, grid.y + 40);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Control");
  await expect(level(page)).toHaveText("100%");
  await page.keyboard.press("Control+0");
  await expect(zoom(page).getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
  await zoom(page).getByRole("button", { name: "100%" }).click();
  await zoom(page).getByRole("button", { name: "Zoom out" }).click();
  await zoom(page).getByRole("button", { name: "Zoom out" }).click();
  await expect(level(page)).toHaveText("80%");
  // At 80% the page is drawn at 80% of its layout width.
  const zoomed = await page.locator(".page-zoom").evaluate((element) => element.getBoundingClientRect().width / (element as HTMLElement).offsetWidth);
  expect(Math.abs(zoomed - 0.8)).toBeLessThan(0.01);
});

test("FLOW-536 AC1, AC3: the editor reopens in its default view, after a cancel or a reload", async ({ page }) => {
  await seed(page);
  for (const reopen of ["cancel", "reload"] as const) {
    await editAtZoom(page, 70);
    // Within the session the dock widens and the inspector floats (AC3).
    const edge = dock(page).getByRole("separator", { name: "Resize dock" });
    await edge.focus();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(edge).toHaveAttribute("aria-valuenow", "368");
    await select(page, namedBlock(page, KEY, "Photo gallery"), "Photo gallery");
    await page.getByRole("button", { name: "Float Inspector" }).click();
    await expect(page.getByRole("complementary", { name: "Inspector" })).toHaveAttribute("data-mode", "floating");
    if (reopen === "cancel") await cancelEditing(page);
    else {
      await page.reload();
      await expect(viewBlock(page, KEY, "gallery")).toBeVisible();
    }
    await startEditing(page);
    await expect(zoom(page).getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
    await expect(dock(page).getByRole("separator", { name: "Resize dock" })).toHaveAttribute("aria-valuenow", "320");
    await expect(page.getByRole("complementary", { name: "Inspector" })).toHaveAttribute("data-mode", "docked");
    await expect(page.locator('[data-selected="true"]')).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("flowbase.editor-prefs.")))).toEqual([]);
    await cancelEditing(page);
  }
});

// Drags row 1's lower edge down by `dy` screen px; returns the saved height.
async function dragRowEdge(page: Page, dy: number) {
  const edge = editGrid(page, KEY).getByRole("separator", { name: "Lower edge of row 1" });
  await edge.scrollIntoViewIfNeeded();
  const at = (await edge.boundingBox())!;
  const x = at.x + 30;
  const y = at.y + at.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 5 });
  await page.mouse.move(x, y + dy, { steps: 5 });
  await page.mouse.up();
  await expect(status(page)).toContainText("px tall");
  await saveAndExit(page);
  return (await stored())!.grid.rows[0].height;
}

test("FLOW-490 AC3: at 70%, a 100 px drag of a row's edge changes its height as a 143 px drag does at 100%", async ({ page }) => {
  const doc = rowsDoc([row([10000], 3000), row([10000], 3000)], [builtin("filters", 0, 0), builtin("gallery", 0, 1)]);
  await seed(page, doc);
  await editAtZoom(page, 100);
  const at100 = await dragRowEdge(page, 143);
  await seed(page, doc);
  // The zoom buttons step by 10% (FLOW-490), so 70% is the nearest to 75%.
  await editAtZoom(page, 70);
  const at70 = await dragRowEdge(page, 100);
  // Seeded at 30% of the reference screen: 270 px (FLOW-528).
  expect(at100).toBeGreaterThan(270);
  expect(Math.abs(at70 - at100), `${at70} vs ${at100}`).toBeLessThanOrEqual(2);
});

test("FLOW-490 AC4: at 70%, free placement and arrow-key nudges store the same position as at 100%", async ({ page }) => {
  await seed(page, rowsDoc([row([10000], 4000), row([10000], 3000)], [builtin("filters", 0, 0), builtin("gallery", 0, 1)]));
  await editAtZoom(page, 70);
  await select(page, namedBlock(page, KEY, "Photo gallery"), "Photo gallery");
  const layout = await inspectorTab(page, "Layout");
  await layout.getByRole("group", { name: "Placement" }).getByRole("button", { name: "Free", exact: true }).click();
  await expect(status(page)).toContainText("Photo gallery is placed freely");
  const list = page.locator(`[data-grid-key="page:${KEY}"][data-item-id="gallery"]`);
  await select(page, list, "Photo gallery");
  // The same drags as FLOW-462's at 100% (free-placement.spec.ts), in screen px
  // at 70%: half the cell each way from the lower right handle, then a quarter
  // of the cell to the right by the name tag.
  const area = (await page.locator(`[data-grid-key="page:${KEY}"][data-free-area="1:0"]`).boundingBox())!;
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    await page.mouse.up();
  };
  const handle = (await list.locator('[data-handle="se"]').boundingBox())!;
  await drag({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, -area.width / 2, -area.height / 2);
  await expect(status(page)).toHaveText("Photo gallery is 50% wide and 50% tall in its cell.");
  await drag(await dragPoint(list), area.width / 4, 0);
  await expect(status(page)).toHaveText("Photo gallery is at 25% across, 0% down of its cell.");
  // The arrow keys nudge by 0.5%, Shift+arrow by 5%, whatever the zoom.
  await list.focus();
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText("Photo gallery is at 25.5% across, 0% down of its cell.");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(status(page)).toHaveText("Photo gallery is at 25.5% across, 5% down of its cell.");
  await saveAndExit(page);
  expect((await stored())!.blocks.find((block) => block.id === "gallery")).toMatchObject({ free: { x: 2550, y: 500, w: 5000, h: 5000 } });
});

test("FLOW-490 AC5: Preview as uses the zoom, and a drawer opened while zoomed is drawn at normal size", async ({ page }) => {
  await seed(page);
  await page.getByRole("button", { name: "Upload photos" }).click();
  const drawer = page.getByRole("dialog").last();
  await expect(drawer).toBeVisible();
  const normal = (await drawer.boundingBox())!.width;
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await editAtZoom(page, 70);
  await choose(editorBar(page).getByRole("combobox", { name: "Preview as" }), { label: "Admin" });
  await expect(level(page)).toHaveText("70%");
  const scale = await page.locator(".page-zoom").evaluate((element) => element.getBoundingClientRect().width / (element as HTMLElement).offsetWidth);
  expect(Math.abs(scale - 0.7)).toBeLessThan(0.01);
  await page.getByRole("button", { name: "Upload photos" }).click();
  await expect(page.getByRole("dialog").last()).toBeVisible();
  expect(Math.abs((await page.getByRole("dialog").last().boundingBox())!.width - normal)).toBeLessThanOrEqual(1);
});

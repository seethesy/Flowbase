import { eq } from "drizzle-orm";
import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { browserDb } from "../database";
import { choose } from "../dropdown";
import { uiLayout } from "../../../worker/db/schema";
import type { LayoutDoc } from "../../../shared/layout";
import { builtin, editBlock, namedBlock, openGridPanel, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { cancelEditing, editorBar, editPage, saveAndExit, select, startEditing } from "../live-edit";

// FLOW-455 on the real Worker and database: the Workspace Builder's editor
// shell. A labelled Edit page button for Admins; the top bar (page and scope,
// Undo and Redo, Preview as, Cancel, Save changes ▾), the tool rail with
// panels that dock, float and close (remembered), the breadcrumb, and the
// selection's mini toolbar with Lock.

const KEY = "inventory.bar";
const PATH = "/#/inventory/bar";
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const editText = (page: Page) => page.getByRole("dialog", { name: "Edit text" });
const stored = async () =>
  browserDb(async (db) => (await db.select().from(uiLayout).where(eq(uiLayout.pageKey, KEY)))[0]?.layout as LayoutDoc | undefined);

async function seed(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH);
  expect((await putLayout(page, KEY, rowsDoc([row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("list", 1, 0)]))).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, KEY, "list")).toBeVisible();
}
// Filters swaps with List by keyboard: right into column 2, or back left.
async function moveFilters(page: Page, back = false) {
  const filters = namedBlock(page, KEY, "Filters");
  await filters.focus();
  // Picked up, the frame's label changes; the keys go to the focused frame.
  await page.keyboard.press("Enter");
  await page.keyboard.press(back ? "ArrowLeft" : "ArrowRight");
  await page.keyboard.press("Enter");
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", back ? /row 1, column 1/ : /row 1, column 2/);
}

test("an Admin's Edit page opens the top bar, the rail and the breadcrumb; there is no device switcher; a non-Admin has no Edit page (AC1, AC6)", async ({ page, browser }) => {
  await seed(page);
  await expect(page.getByRole("button", { name: "Edit screen text" })).toHaveCount(0);
  await startEditing(page);
  const bar = editorBar(page);
  for (const name of ["Undo", "Redo", "Cancel"]) await expect(bar.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await expect(bar.getByRole("combobox", { name: "Preview as" })).toBeVisible();
  for (const name of ["Add", "Structure", "Grid", "Menu", "Words", "Deleted"])
    await expect(page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name, exact: true })).toBeVisible();
  const crumbs = page.getByRole("navigation", { name: "Selection" });
  await expect(crumbs).toBeVisible();
  // AC6: no Desktop / Tablet / Phone switcher.
  for (const name of [/^Desktop$/, /^Tablet$/, /^Phone$/]) await expect(bar.getByRole("button", { name })).toHaveCount(0);
  // The breadcrumb follows the selection; Esc selects its parent.
  await select(page, namedBlock(page, KEY, "List"), "List");
  await expect(crumbs).toHaveText(/Row 1 \(30% of screen\)\s*›\s*Column 2\s*›\s*List$/);
  await page.keyboard.press("Escape");
  await expect(crumbs).not.toContainText("List");
  await cancelEditing(page);

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto(PATH);
  await expect(other.getByRole("heading").first()).toBeVisible();
  await expect(editPage(other)).toHaveCount(0);
  await context.close();
});

test("Undo and Redo step through a move, a wording change and a nav heading, and Cancel restores the saved state (AC2)", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  const bar = editorBar(page);
  await moveFilters(page);
  await sidebar(page).getByText("Sales", { exact: true }).click();
  await editText(page).getByRole("textbox", { name: "Text" }).fill("Selling");
  await editText(page).getByRole("button", { name: "Done" }).click();
  await sidebar(page).getByRole("button", { name: "Add heading" }).click();
  await page.getByRole("textbox", { name: "New heading" }).fill("Partners");
  await page.getByRole("textbox", { name: "New heading" }).press("Enter");
  await expect(sidebar(page).getByText("Partners", { exact: true })).toBeVisible();
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();

  // Undo, step by step, back to the start.
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect(sidebar(page).getByText("Partners", { exact: true })).toHaveCount(0);
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect(sidebar(page).getByText("Sales", { exact: true })).toBeVisible();
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", /row 1, column 2/);
  // Ctrl+Z works too, outside text fields (focus is on the Undo button).
  await page.keyboard.press("Control+z");
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", /row 1, column 1/);
  await expect(bar.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(bar.getByRole("button", { name: "Save changes" })).toBeDisabled();

  // Redo brings each back.
  await bar.getByRole("button", { name: "Redo" }).click();
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", /row 1, column 2/);
  await page.keyboard.press("Control+Shift+z");
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();
  await bar.getByRole("button", { name: "Redo" }).click();
  await expect(sidebar(page).getByText("Partners", { exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Redo" })).toBeDisabled();

  // Cancel discards everything: the saved layout, wording and menu.
  await cancelEditing(page);
  await expect(sidebar(page).getByText("Partners", { exact: true })).toHaveCount(0);
  await expect(sidebar(page).getByText("Sales", { exact: true })).toBeVisible();
  const filters = await viewBlock(page, KEY, "filters").boundingBox();
  const list = await viewBlock(page, KEY, "list").boundingBox();
  expect(filters!.x).toBeLessThan(list!.x);
  expect((await stored())?.blocks.find((block) => block.id === "filters")).toMatchObject({ x: 0 });
});

test("Save changes ▾ › Save and exit saves wording, layout and menu together once and leaves edit mode (AC3)", async ({ page }) => {
  await seed(page);
  const puts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("/api/")) puts.push(new URL(request.url()).pathname);
  });
  await startEditing(page);
  await moveFilters(page);
  await sidebar(page).getByText("Sales", { exact: true }).click();
  await editText(page).getByRole("textbox", { name: "Text" }).fill("Selling");
  await editText(page).getByRole("button", { name: "Done" }).click();
  await sidebar(page).getByRole("button", { name: "Add heading" }).click();
  await page.getByRole("textbox", { name: "New heading" }).fill("Partners");
  await page.getByRole("textbox", { name: "New heading" }).press("Enter");
  await saveAndExit(page);
  expect(puts.filter((path) => path === "/api/copy")).toHaveLength(1);
  expect(puts.filter((path) => path === `/api/layout/${KEY}`)).toHaveLength(1);
  expect(puts.filter((path) => !path.startsWith("/api/copy") && !path.startsWith("/api/layout/"))).toHaveLength(1);
  await expect(sidebar(page).getByText("Partners", { exact: true })).toBeVisible();
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();
  expect((await stored())?.blocks.find((block) => block.id === "filters")).toMatchObject({ x: 1 });
  // Save and keep editing stays in edit mode.
  await startEditing(page);
  await moveFilters(page, true);
  await editorBar(page).getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("menuitem", { name: "Save and keep editing" }).click();
  await expect(editorBar(page).getByRole("button", { name: "Save changes" })).toBeDisabled();
  await expect(editorBar(page)).toBeVisible();
  await cancelEditing(page);
});

test("a locked card can't be moved or deleted; unlocking restores both (AC4)", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  const tools = await select(page, namedBlock(page, KEY, "Filters"), "Filters");
  await tools.getByRole("button", { name: "Lock Filters" }).click();
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("data-locked", "true");
  await expect(editBlock(page, KEY, "filters").getByText("Locked", { exact: true })).toBeVisible();
  await expect(tools.getByRole("button", { name: "Move Filters" })).toBeDisabled();
  await expect(tools.getByRole("button", { name: "Delete Filters" })).toBeDisabled();
  // The keyboard can't pick it up, and List can't be swapped onto it.
  const filters = namedBlock(page, KEY, "Filters");
  await filters.focus();
  await filters.press("Enter");
  await expect(editorBar(page).getByRole("status")).toHaveText("Filters is locked. Unlock it to move it.");
  const list = namedBlock(page, KEY, "List");
  await list.focus();
  await list.press("Enter");
  await list.press("ArrowLeft");
  await list.press("Enter");
  await expect(editorBar(page).getByRole("status")).toHaveText("Filters is locked. Unlock it first.");
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", /row 1, column 1/);
  // Saved locked; unlocking restores Move and Delete.
  await saveAndExit(page);
  expect((await stored())?.blocks.find((block) => block.id === "filters")).toMatchObject({ locked: true });
  await startEditing(page);
  const again = await select(page, namedBlock(page, KEY, "Filters"), "Filters");
  await again.getByRole("button", { name: "Unlock Filters" }).click();
  await expect(again.getByRole("button", { name: "Move Filters" })).toBeEnabled();
  await expect(again.getByRole("button", { name: "Delete Filters" })).toBeEnabled();
  await moveFilters(page);
  await cancelEditing(page);
});

test("panels dock, float and close, and the choice is restored after reload (AC5)", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  let panel = await openGridPanel(page);
  await expect(panel).toHaveAttribute("data-mode", "docked");
  await panel.getByRole("button", { name: "Float Grid panel" }).click();
  await expect(panel).toHaveAttribute("data-mode", "floating");
  // Drag it by its header.
  const header = panel.locator(".editor-floating-header strong");
  const start = (await header.boundingBox())!;
  await page.mouse.move(start.x + 10, start.y + 5);
  await page.mouse.down();
  await page.mouse.move(start.x + 210, start.y + 105, { steps: 6 });
  await page.mouse.up();
  const moved = (await panel.boundingBox())!;
  await page.reload();
  await startEditing(page);
  panel = page.getByRole("complementary", { name: "Grid panel" });
  await expect(panel).toHaveAttribute("data-mode", "floating");
  const restored = (await panel.boundingBox())!;
  expect(Math.abs(restored.x - moved.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(restored.y - moved.y)).toBeLessThanOrEqual(2);
  await panel.getByRole("button", { name: "Close Grid panel" }).click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await startEditing(page);
  await expect(page.getByRole("complementary", { name: "Grid panel" })).toHaveCount(0);
  // The inspector docks, floats and closes the same way, for a selected card.
  await select(page, namedBlock(page, KEY, "List"), "List");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector.getByRole("tab", { name: "Layout" })).toBeVisible();
  await inspector.getByRole("button", { name: "Close Inspector" }).click();
  await expect(inspector).toHaveCount(0);
  await editorBar(page).getByRole("button", { name: "Open inspector" }).click();
  await expect(page.getByRole("complementary", { name: "Inspector" })).toBeVisible();
});

test("Fill the whole space is on by default and can be turned off in the inspector's Layout tab (FLOW-461 toggle)", async ({ page }) => {
  await seed(page);
  await startEditing(page);
  await select(page, namedBlock(page, KEY, "Filters"), "Filters");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("tab", { name: "Layout" }).click();
  const fill = inspector.getByRole("checkbox", { name: "Fill the whole space" });
  await expect(fill).toBeChecked();
  await fill.uncheck();
  await saveAndExit(page);
  expect((await stored())?.blocks.find((block) => block.id === "filters")).toMatchObject({ fill: false });
  await expect(viewBlock(page, KEY, "filters")).toHaveAttribute("data-fill", "false");
});

test("Preview as a role shows the page as that role sees it, without edit chrome", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH);
  const doc = rowsDoc([row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("list", 1, 0, 1, 1, { visibleTo: ["admin"] })]);
  expect((await putLayout(page, KEY, doc)).status).toBe(200);
  await page.reload();
  await startEditing(page);
  await choose(editorBar(page).getByRole("combobox", { name: "Preview as" }), { label: "Salesperson" });
  await expect(viewBlock(page, KEY, "list")).toHaveCount(0);
  await expect(viewBlock(page, KEY, "filters")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Editor tools" })).toHaveCount(0);
  await editorBar(page).getByRole("button", { name: "Back to editing" }).click();
  await expect(editBlock(page, KEY, "list")).toBeVisible();
  await cancelEditing(page);
});

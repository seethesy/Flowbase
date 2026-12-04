import { test, expect, type Page } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { builtin, editBlock, namedBlock, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { cancelEditing, editorBar, saveAndExit, startEditing } from "../live-edit";

// FLOW-538 on the real Worker and database: no sidebar while editing, the
// canvas doesn't navigate, and the top bar's Page menu opens another page with
// the session's changes kept; one Save covers every page.

const pageMenu = (page: Page) => page.getByRole("dialog", { name: "Page menu" });
async function openPage(page: Page, name: string, search?: string) {
  await editorBar(page).getByRole("button", { name: "Page", exact: true }).click();
  if (search) await pageMenu(page).getByRole("searchbox", { name: "Search pages" }).fill(search);
  await pageMenu(page).getByRole("menuitemradio", { name, exact: true }).click();
  await expect(pageMenu(page)).toHaveCount(0);
}
const filtersRight = rowsDoc([row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("list", 1, 0)]);
async function moveFilters(page: Page, key: string) {
  await namedBlock(page, key, "Filters").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(editBlock(page, key, "filters")).toHaveAttribute("aria-label", /row 1, column 2/);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("the sidebar is gone while editing and the canvas's tabs don't navigate (AC1, AC2)", async ({ page }) => {
  await page.goto("/#/sales/overview");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await startEditing(page);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Sales pages" }).getByRole("link", { name: "Pricing" }).click();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/sales\/overview$/);
  await expect(editorBar(page)).toBeVisible();
  await cancelEditing(page);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});

test("the Page menu opens Sales › Pricing in the editor with the current page checked; Back stays in the editor (AC3)", async ({ page }) => {
  await page.goto("/#/sales/overview");
  await startEditing(page);
  await editorBar(page).getByRole("button", { name: "Page", exact: true }).click();
  await expect(pageMenu(page).getByRole("menuitemradio", { name: "Sales › Overview", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await openPage(page, "Sales › Pricing", "pric");
  await expect(page).toHaveURL(/#\/sales\/pricing$/);
  await expect(editorBar(page)).toBeVisible();
  await editorBar(page).getByRole("button", { name: "Page", exact: true }).click();
  await expect(pageMenu(page).getByRole("menuitemradio", { name: "Sales › Pricing", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page).toHaveURL(/#\/sales\/overview$/);
  await expect(editorBar(page)).toBeVisible();
  await cancelEditing(page);
});

test("changes on two pages show as 2 pages changed and one Save keeps both (AC4)", async ({ page }) => {
  await page.goto("/#/inventory/bar");
  expect((await putLayout(page, "inventory.bar", filtersRight)).status).toBe(200);
  expect((await putLayout(page, "inventory.list", filtersRight)).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, "inventory.bar", "list")).toBeVisible();
  await startEditing(page);
  await moveFilters(page, "inventory.bar");
  await openPage(page, "Inventory › Inventory");
  await expect(page).toHaveURL(/#\/inventory$/);
  await moveFilters(page, "inventory.list");
  await expect(editorBar(page).getByText("2 pages changed")).toBeVisible();
  await saveAndExit(page);
  for (const [path, key] of [["/#/inventory/bar", "inventory.bar"], ["/#/inventory", "inventory.list"]]) {
    await page.goto(path);
    await startEditing(page);
    await expect(editBlock(page, key, "filters")).toHaveAttribute("aria-label", /row 1, column 2/);
    await cancelEditing(page);
  }
});

test("Records › Event opens the last event viewed (AC5)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await expect(page.getByRole("heading", { name: "Fall gala", level: 1 })).toBeVisible();
  await page.goto("/#/sales/overview");
  await startEditing(page);
  await openPage(page, "Records › Event", "event");
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}$`));
  await expect(editorBar(page)).toBeVisible();
  await cancelEditing(page);
});

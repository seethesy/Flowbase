import { test, expect, type Page } from "../auth-fixture";
import { builtin, editBlock, namedBlock, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { cancelEditing, editorBar, openPanel, saveAndExit, startEditing, unfoldSidebar } from "../live-edit";

// FLOW-468 on the real Worker and database: unsaved live-edit changes survive
// a reload on this device. The next Edit page offers them; Pick up shows them
// as unsaved, Throw them away and Save leave no notice behind.

const KEY = "inventory.bar";
const PATH = "/#/inventory/bar";
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const editText = (page: Page) => page.getByRole("dialog", { name: "Edit text" });
const notice = (page: Page) => page.getByRole("region", { name: "Unsaved changes" });

async function seed(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH);
  expect((await putLayout(page, KEY, rowsDoc([row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("list", 1, 0)]))).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, KEY, "list")).toBeVisible();
}
async function rename(page: Page, from: string, to: string) {
  await sidebar(page).getByText(from, { exact: true }).click();
  await editText(page).getByRole("textbox", { name: "Text" }).fill(to);
  await editText(page).getByRole("button", { name: "Done" }).click();
  await expect(sidebar(page).getByText(to, { exact: true })).toBeVisible();
}
// Four changes: a page layout (Filters moves right), two wordings and a new
// menu heading.
async function fourChanges(page: Page) {
  await startEditing(page);
  await namedBlock(page, KEY, "Filters").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", /row 1, column 2/);
  await unfoldSidebar(page);
  await rename(page, "Sales", "Selling");
  await rename(page, "Marketing", "Outreach");
  // FLOW-466: the Menu panel's + Add heading.
  const menu = await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Add heading" }).click();
  await menu.getByRole("textbox", { name: "New heading" }).fill("Partners");
  await menu.getByRole("textbox", { name: "New heading" }).press("Enter");
  await expect(editorBar(page).getByText("4 unsaved changes")).toBeVisible();
  // Kept a second after the last change.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("flowbase.live-edit-draft.")))).toBe(true);
}

test("4 changes survive a reload: the notice offers them and Pick up shows all 4 as unsaved (AC1)", async ({ page }) => {
  await seed(page);
  await fourChanges(page);
  await page.reload();
  await expect(viewBlock(page, KEY, "list")).toBeVisible();
  // Nothing was saved.
  await expect(sidebar(page).getByText("Sales", { exact: true })).toBeVisible();
  await startEditing(page);
  await expect(notice(page)).toContainText("You have 4 unsaved changes from");
  await notice(page).getByRole("button", { name: "Pick up where I left off" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(editorBar(page).getByText("4 unsaved changes")).toBeVisible();
  await expect(editBlock(page, KEY, "filters")).toHaveAttribute("aria-label", /row 1, column 2/);
  await unfoldSidebar(page);
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();
  await expect(sidebar(page).getByText("Outreach", { exact: true })).toBeVisible();
  await expect(sidebar(page).getByText("Partners", { exact: true })).toBeVisible();
  await cancelEditing(page);
});

test("Throw them away clears the draft: the next Edit page shows no notice (AC2)", async ({ page }) => {
  await seed(page);
  await fourChanges(page);
  await page.reload();
  await startEditing(page);
  await notice(page).getByRole("button", { name: "Throw them away" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(editorBar(page).getByText(/unsaved change/)).toHaveCount(0);
  await cancelEditing(page);
  await page.reload();
  await startEditing(page);
  await expect(editorBar(page)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await cancelEditing(page);
});

test("after Save, reloading and editing shows no notice (AC3)", async ({ page }) => {
  await seed(page);
  await fourChanges(page);
  await saveAndExit(page);
  await page.reload();
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();
  await startEditing(page);
  await expect(editorBar(page)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await cancelEditing(page);
});

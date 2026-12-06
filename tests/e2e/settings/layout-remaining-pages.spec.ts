import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { editGrid, halfWidthAndMove, namedBlock, openGridPanel } from "./page-grid-helpers";
import { startEditing, saveAndExit, tool } from "../live-edit";

for (const entry of [
  { path: "/#/documents", key: "documents.library", block: "documents-table", name: "Documents" },
  { path: "/#/profile", key: "notifications.settings", block: "preferences", name: "Notification preferences" },
  { path: "sop", key: "sops.detail", block: "edit-history", name: "Edit history" },
  { path: "task", key: "tasks.detail", block: "checklist", name: "Checklist" },
]) {
  test(`FLOW-283: ${entry.key} moves, saves and keeps its record controls`, async ({ page, browser }) => {
    let path = entry.path;
    if (path === "sop") {
      await page.goto("/#/sops/new");
      await page.getByLabel("Title", { exact: true }).fill("Sample procedure");
      await page.getByLabel("Category", { exact: true }).fill("Production");
      await page.getByRole("textbox", { name: "SOP content" }).fill("Keep this record text intact.");
      await page.getByRole("button", { name: "Save SOP" }).click();
      await expect(page.getByRole("heading", { name: "Sample procedure" })).toBeVisible();
      path = page.url();
    } else if (path === "task") {
      await page.goto("/#/tasks/all");
      await page.getByRole("button", { name: "New task" }).click();
      const form = page.getByRole("dialog");
      await form.getByLabel("Title", { exact: true }).fill("Sample task");
      await form.getByRole("button", { name: "Add task" }).click();
      await page.getByRole("link", { name: "Sample task", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Sample task" })).toBeVisible();
      path = page.url();
    } else await page.goto(path);
    await startEditing(page);
    // A second column in its row: the block is half width, then moves (FLOW-458).
    await halfWidthAndMove(page, entry.key, entry.name);
    if (entry.path === "sop") {
      // Edit history goes up beside Procedure, into the new column's top cell.
      await (await openGridPanel(page)).getByRole("button", { name: "Add a column to row 1" }).click();
      const item = namedBlock(page, entry.key, entry.name);
      await item.focus();
      await page.keyboard.press("Enter");
      // Up to row 1 (rows between have their own columns), then its right cell.
      for (let n = 0; n < 10; n++) await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await expect(namedBlock(page, entry.key, entry.name)).toHaveAttribute("aria-label", /row 1, column 2/);
      await expect(editGrid(page, entry.key)).toBeVisible();
      await (await tool(page, "SOP facts", "Delete SOP facts")).click();
      await page.getByRole("dialog", { name: "Delete SOP facts?", exact: true }).getByRole("button", { name: "Confirm", exact: true }).click();
    }
    await saveAndExit(page);
    const selector = `.page-grid[data-page-layout="${entry.key}"] > .grid-line > [data-block-id="${entry.block}"]`;
    await expect(page.locator(selector)).toHaveCSS("grid-column-end", "span 1");
    const context = await browser.newContext();
    const other = await context.newPage();
    await mockBrowserAuth(other, { userId: seedUsers.find((u) => u.role === "sales_manager")!.id });
    await other.goto(path);
    await expect(other.locator(selector)).toHaveCSS("grid-column-end", "span 1");
    if (entry.path === "sop") {
      await expect(other.locator('[data-block-id="sop-header-facts"]')).toHaveCount(0);
      await expect(other.getByText("Keep this record text intact.", { exact: true })).toBeVisible();
    }
    await context.close();
    if (entry.path === "sop") {
      await expect(page.getByText("Keep this record text intact.", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Edit SOP", exact: true }).click();
      await page.getByRole("textbox", { name: "SOP content" }).fill("Changed only through the SOP editor.");
      await page.getByRole("button", { name: "Save SOP" }).click();
      await expect(page.getByText("Changed only through the SOP editor.", { exact: true })).toBeVisible();
      // A second record inherits the same page layout, while its procedure is its own data.
      await page.goto("/#/sops/new");
      await page.getByLabel("Title", { exact: true }).fill("Another procedure");
      await page.getByLabel("Category", { exact: true }).fill("Kitchen");
      await page.getByRole("textbox", { name: "SOP content" }).fill("Another record's own procedure.");
      await page.getByRole("button", { name: "Save SOP" }).click();
      await expect(page.getByRole("heading", { name: "Another procedure", exact: true })).toBeVisible();
      await expect(page.locator('[data-block-id="sop-header-facts"]')).toHaveCount(0);
      await expect(page.locator(selector)).toHaveCSS("grid-column-end", "span 1");
    }
    if (entry.path === "task") {
      await page.getByLabel("New checklist item").fill("Check sample crate");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByText("Check sample crate", { exact: true })).toBeVisible();
    }
  });
}

import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { juniper } from "../fixtures";
import { seedRecords } from "../database";
import { builtin, edit, editBlock, gridDoc, putLayout, save, viewBlock } from "./page-grid-helpers";
import { cancelEditing, openPanel } from "../live-edit";

// Arranging the sidebar in live edit (FLOW-405), now in the editor's Menu
// panel (FLOW-466), and hiding things from Admin's own normal view (FLOW-406),
// on the real Worker and database.
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const salesTabs = (page: Page) => page.getByRole("navigation", { name: "Sales pages" });
const tabNames = async (page: Page) => {
  await expect(salesTabs(page).getByRole("link").first()).toBeVisible();
  return (await salesTabs(page).getByRole("link").allTextContents()).map((text) => text.replace(/Hidden$/, "").trim());
};

test("Admin adds a Vendors notes tab under Sales with a note; everyone who sees Sales gets it (FLOW-405 AC1)", async ({
  page,
  browser,
}) => {
  await page.goto("/#/sales/overview");
  await edit(page);
  const menu = await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Add tab under Sales" }).click();
  await menu.getByRole("textbox", { name: "New tab under Sales" }).fill("Vendors notes");
  await menu.getByRole("textbox", { name: "New tab under Sales" }).press("Enter");
  await expect(salesTabs(page).getByRole("link", { name: "Vendors notes" })).toBeVisible();
  // Live edit doesn't leave a page with unsaved changes: save, then open the tab.
  await save(page);
  await salesTabs(page).getByRole("link", { name: "Vendors notes" }).click();
  await expect(page).toHaveURL(/#\/sales\/p\/vendors-notes$/);
  await expect(page.getByRole("heading", { name: "Vendors notes" })).toBeVisible();
  await edit(page);
  await (await openPanel(page, "Add")).getByRole("button", { name: "Note", exact: true }).click();
  // The blank page has an empty cell: the note goes there.
  await page.getByRole("button", { name: /^Place here: Empty/ }).first().click();
  // FLOW-525: a canvas text opens for typing on a double click.
  await page.getByRole("textbox", { name: "Note text" }).last().dblclick();
  await page.getByRole("textbox", { name: "Note text" }).last().fill("Call the linen vendor by Friday");
  await save(page);
  await expect(salesTabs(page).getByRole("link", { name: "Vendors notes" })).toBeVisible();
  await expect(page.getByText("Call the linen vendor by Friday")).toBeVisible();

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/sales/overview");
  await salesTabs(other).getByRole("link", { name: "Vendors notes" }).click();
  await expect(other.getByText("Call the linen vendor by Friday")).toBeVisible();
  await expect(other.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Vendors notes");
  await context.close();
});

test("reordering Sales tabs with the keyboard changes the order and the heading's first tab for everyone (FLOW-405 AC2, AC5)", async ({
  page,
  browser,
}) => {
  await page.goto("/#/sales/overview");
  const before = await tabNames(page);
  expect(before[0]).toBe("Overview");
  await edit(page);
  // Keyboard only: focus the Menu panel's arrow button and press Enter.
  const down = (await openPanel(page, "Menu")).getByRole("button", { name: "Move Sales › Overview down" });
  await down.focus();
  await page.keyboard.press("Enter");
  await save(page);
  const after = await tabNames(page);
  expect(after.slice(0, 2)).toEqual([before[1], "Overview"]);

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/calendar");
  await sidebar(other).getByRole("link", { name: "Sales" }).click();
  await expect(other).toHaveURL(/#\/sales\/past-events$/);
  await context.close();
});

test("removing a tab hides it for everyone and Restore brings it back; Cancel discards (FLOW-405 AC3, AC4)", async ({ page, browser }) => {
  await page.goto("/#/sales/overview");
  await edit(page);
  const menu = await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Sales › Pricing", exact: true }).click();
  await menu.getByRole("button", { name: "Remove Sales › Pricing" }).click();
  await expect(salesTabs(page).getByRole("link", { name: "Pricing" })).toHaveCount(0);
  await save(page);
  await expect(salesTabs(page).getByRole("link", { name: "Pricing" })).toHaveCount(0);

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/sales/pricing");
  await expect(other.getByRole("heading", { name: "Not available for your role" })).toBeVisible();
  await context.close();

  // The editor reopens in its default view (FLOW-536): open the Menu panel again.
  await edit(page);
  await openPanel(page, "Menu");
  await expect(menu.getByRole("heading", { name: "Removed (1)" })).toBeVisible();
  await menu.getByRole("region", { name: "Removed headings and tabs" }).getByRole("button", { name: "Restore Sales › Pricing" }).click();
  await save(page);
  await expect(salesTabs(page).getByRole("link", { name: "Pricing" })).toBeVisible();

  // Cancel discards the session's tab changes.
  await edit(page);
  await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Sales › Analytics", exact: true }).click();
  await menu.getByRole("button", { name: "Remove Sales › Analytics" }).click();
  await cancelEditing(page);
  await expect(salesTabs(page).getByRole("link", { name: "Analytics" })).toBeVisible();
  await page.reload();
  await expect(salesTabs(page).getByRole("link", { name: "Analytics" })).toBeVisible();
});

test("Admin adds and renames a heading of their own, and moves it up (FLOW-405 A1)", async ({ page }) => {
  await page.goto("/#/sales/overview");
  await edit(page);
  const menu = await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Add heading" }).click();
  await menu.getByRole("textbox", { name: "New heading" }).fill("Partners");
  await menu.getByRole("textbox", { name: "New heading" }).press("Enter");
  await menu.getByRole("button", { name: "Partners", exact: true }).click();
  await menu.getByRole("textbox", { name: "Name of Partners" }).fill("Vendor partners");
  await menu.getByRole("textbox", { name: "Name of Partners" }).press("Enter");
  await menu.getByRole("button", { name: "Move Vendor partners up" }).click();
  await save(page);
  await sidebar(page).getByRole("link", { name: "Vendor partners" }).click();
  // The address keeps the id it was created with.
  await expect(page).toHaveURL(/#\/partners\/p\/overview$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
});

test("Admin hides Marketing › SEO from Admin: gone in normal view, dimmed with Hidden in live edit (FLOW-406 AC1, AC3, AC4)", async ({
  page,
  browser,
}) => {
  await page.goto("/#/marketing/overview");
  const marketing = page.getByRole("navigation", { name: "Marketing pages" });
  await edit(page);
  await page.getByRole("button", { name: "Who sees Marketing › SEO" }).click();
  await page.getByRole("dialog", { name: "Who sees Marketing › SEO" }).getByRole("checkbox", { name: /^Admin/ }).uncheck();
  // Settings and live edit can't be hidden from Admin: the sidebar shows no
  // eye buttons while editing (FLOW-486); the Menu panel says so.
  await expect(page.getByRole("button", { name: "Who sees Settings" })).toHaveCount(0);
  await save(page);
  await expect(marketing.getByRole("link", { name: "SEO" })).toHaveCount(0);
  await page.goto("/#/marketing/seo");
  await expect(page.getByRole("heading", { name: "Not available for your role" })).toBeVisible();
  await page.getByRole("button", { name: "Show in live edit" }).click();
  const seo = page.getByRole("navigation", { name: "Marketing pages" }).getByRole("link", { name: /^SEO/ });
  await expect(seo).toHaveClass(/nav-is-hidden/);
  await expect(seo).toContainText("Hidden");
  await cancelEditing(page);
  await page.goto("/#/marketing/overview");
  await expect(page.getByRole("navigation", { name: "Marketing pages" }).getByRole("link", { name: /^SEO/ })).toHaveCount(0);

  // Other roles still see it.
  const marketer = seedUsers.find((user) => user.role === "marketing")!;
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: marketer.id });
  await other.goto("/#/marketing/overview");
  await expect(other.getByRole("navigation", { name: "Marketing pages" }).getByRole("link", { name: "SEO" })).toBeVisible();
  await context.close();
});

test("a block hidden from Admin shows dimmed in live edit and not in normal view (FLOW-406 AC2)", async ({ page }) => {
  await seedRecords({ clients: [juniper()] });
  await page.goto(`/#/clients/${juniper().id}`);
  const doc = gridDoc([10000], [5000, 5000], [
    builtin("client-facts", 0, 0),
    builtin("contacts", 0, 1, 1, 1, { visibleTo: ["sales_manager"] }),
  ]);
  expect((await putLayout(page, "clients.detail", doc)).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, "clients.detail", "client-facts")).toBeVisible();
  await expect(viewBlock(page, "clients.detail", "contacts")).toHaveCount(0);
  await edit(page);
  const hidden = editBlock(page, "clients.detail", "contacts");
  await expect(hidden).toHaveClass(/is-hidden-from/);
  await expect(hidden.getByText("Hidden", { exact: true })).toBeVisible();
});

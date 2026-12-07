import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { juniper } from "../fixtures";
import { seedRecords } from "../database";
import { builtin, edit, editBlock, gridDoc, putLayout, save, viewBlock } from "./page-grid-helpers";
import { cancelEditing, openPanel, startEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";
import { choose } from "../dropdown";

// Arranging the sidebar (FLOW-405), now on Settings › Navigation (FLOW-539)
// instead of the editor's Menu panel (FLOW-466), and hiding things from
// Admin's own normal view (FLOW-406), on the real Worker and database.
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const salesTabs = (page: Page) => page.getByRole("navigation", { name: "Sales pages" });
const tabNames = async (page: Page) => {
  await expect(salesTabs(page).getByRole("link").first()).toBeVisible();
  return (await salesTabs(page).getByRole("link").allTextContents()).map((text) => text.replace(/Hidden$/, "").trim());
};
async function openNavigation(page: Page) {
  await page.goto("/#/settings?view=navigation");
  await expect(page.getByRole("list", { name: "Sidebar headings" })).toBeVisible();
}
async function saveNavigation(page: Page) {
  await page.getByRole("button", { name: "Save navigation" }).click();
  await expect(page.getByRole("button", { name: "Save navigation" })).toBeDisabled();
}
async function asSalesperson(page: Page, path: string) {
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto(path);
  return { other, close: () => context.close() };
}

test("Admin adds a Vendors notes tab under Sales with a note; everyone who sees Sales gets it (FLOW-405 AC1)", async ({ page }) => {
  await openNavigation(page);
  await page.getByRole("button", { name: "Add tab under Sales" }).click();
  await page.getByRole("textbox", { name: "New tab under Sales" }).fill("Vendors notes");
  await page.getByRole("textbox", { name: "New tab under Sales" }).press("Enter");
  await expect(page.getByRole("complementary", { name: "Sidebar preview" })).toContainText("Vendors notes");
  await saveNavigation(page);
  await page.goto("/#/sales/overview");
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
  await expect(page.getByText("Call the linen vendor by Friday")).toBeVisible();

  const { other, close } = await asSalesperson(page, "/#/sales/overview");
  await salesTabs(other).getByRole("link", { name: "Vendors notes" }).click();
  await expect(other.getByText("Call the linen vendor by Friday")).toBeVisible();
  await expect(other.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Vendors notes");
  await close();
});

test("reordering Sales tabs with the keyboard changes the order and the heading's first tab for everyone (FLOW-405 AC2, AC5)", async ({ page }) => {
  await page.goto("/#/sales/overview");
  const before = await tabNames(page);
  expect(before[0]).toBe("Overview");
  await openNavigation(page);
  const down = page.getByRole("button", { name: "Move Sales › Overview down" });
  await down.focus();
  await page.keyboard.press("Enter");
  await saveNavigation(page);
  await page.goto("/#/sales/overview");
  const after = await tabNames(page);
  expect(after.slice(0, 2)).toEqual([before[1], "Overview"]);

  const { other, close } = await asSalesperson(page, "/#/events/overview");
  await sidebar(other).getByRole("link", { name: "Sales" }).click();
  await expect(other).toHaveURL(/#\/sales\/past-events$/);
  await close();
});

test("hiding a tab hides it for everyone and Show brings it back; Discard changes drops unsaved ones (FLOW-405 AC3, AC4)", async ({ page }) => {
  await openNavigation(page);
  await page.getByRole("button", { name: "Hide Sales › Pricing" }).click();
  await expect(page.getByRole("complementary", { name: "Sidebar preview" })).not.toContainText("Pricing");
  await saveNavigation(page);
  await page.goto("/#/sales/overview");
  await expect(salesTabs(page).getByRole("link", { name: "Pricing" })).toHaveCount(0);

  const { other, close } = await asSalesperson(page, "/#/sales/pricing");
  await expect(other.getByRole("heading", { name: "Not available for your role" })).toBeVisible();
  await close();

  await openNavigation(page);
  await page.getByRole("button", { name: "Show Sales › Pricing" }).click();
  await saveNavigation(page);
  await page.goto("/#/sales/overview");
  await expect(salesTabs(page).getByRole("link", { name: "Pricing" })).toBeVisible();

  await openNavigation(page);
  await page.getByRole("button", { name: "Hide Sales › Analytics" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("button", { name: "Hide Sales › Analytics" })).toBeVisible();
  await page.goto("/#/sales/overview");
  await expect(salesTabs(page).getByRole("link", { name: "Analytics" })).toBeVisible();
});

test("Admin adds and renames a heading of their own, and moves it up (FLOW-405 A1, FLOW-539 AC1)", async ({ page }) => {
  await openNavigation(page);
  await page.getByRole("button", { name: "Add heading" }).click();
  await page.getByRole("textbox", { name: "New heading" }).fill("Partners");
  await page.getByRole("textbox", { name: "New heading" }).press("Enter");
  await page.getByRole("textbox", { name: "Name of Partners", exact: true }).fill("Vendor partners");
  await page.getByRole("textbox", { name: "Name of Partners", exact: true }).press("Enter");
  await expect(page.getByRole("complementary", { name: "Sidebar preview" })).toContainText("Vendor partners");
  await page.getByRole("button", { name: "Move Vendor partners up", exact: true }).click();
  await saveNavigation(page);
  await page.goto("/#/events/overview");
  await sidebar(page).getByRole("link", { name: "Vendor partners" }).click();
  // The address keeps the id it was created with.
  await expect(page).toHaveURL(/#\/partners\/p\/overview$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
});

test("Pricing moves under Events with a receipt icon; its page and wording stay (FLOW-539 AC1, AC3)", async ({ page }) => {
  await openNavigation(page);
  await choose(page.getByRole("combobox", { name: "Heading for Sales › Pricing" }), { label: "Events" });
  await page.getByRole("button", { name: "Icon for Events › Pricing" }).click();
  const picker = page.getByRole("dialog", { name: "Icon for Events › Pricing" });
  await picker.getByRole("searchbox", { name: "Search icons" }).fill("rece");
  await picker.getByRole("button", { name: "Receipt" }).click();
  await saveNavigation(page);
  await page.goto("/#/events/overview");
  const events = page.getByRole("navigation", { name: "Events pages" });
  const pricing = events.getByRole("link", { name: "Pricing" });
  await expect(pricing).toBeVisible();
  await expect(pricing.locator(".section-tab-icon")).toBeVisible();
  await pricing.click();
  await expect(page).toHaveURL(/#\/sales\/pricing$/);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Events");
});

test("Visible to hides a tab from a role; Settings can't be hidden (FLOW-539 AC2, AC4)", async ({ page }) => {
  await openNavigation(page);
  await expect(page.getByRole("button", { name: "Hide Settings", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hide Dashboard", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Visible to: Sales › Pricing" }).click();
  await page.getByRole("group", { name: "Visible to Sales › Pricing" }).getByRole("checkbox", { name: /^Salesperson/ }).uncheck();
  await saveNavigation(page);
  await page.goto("/#/sales/overview");
  await expect(salesTabs(page).getByRole("link", { name: "Pricing" })).toBeVisible();
  const { other, close } = await asSalesperson(page, "/#/sales/overview");
  await expect(salesTabs(other).getByRole("link", { name: "Overview" })).toBeVisible();
  await expect(salesTabs(other).getByRole("link", { name: "Pricing" })).toHaveCount(0);
  await close();
});

test("Admin hides Marketing › SEO from Admin: gone in normal view, dimmed with Hidden in live edit (FLOW-406 AC1, AC3, AC4)", async ({ page }) => {
  await openNavigation(page);
  await page.getByRole("button", { name: "Visible to: Marketing › SEO" }).click();
  await page.getByRole("group", { name: "Visible to Marketing › SEO" }).getByRole("checkbox", { name: /^Admin/ }).uncheck();
  await saveNavigation(page);
  await page.goto("/#/marketing/overview");
  const marketing = page.getByRole("navigation", { name: "Marketing pages" });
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
  const context = await page.context().browser()!.newContext();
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

test("with no saved icon choice, Sales shows Trending up and Leads the inbox at 1280 × 800 (FLOW-699 AC1)", async ({ page, isMobile }) => {
  test.skip(isMobile, "The sidebar is the desktop menu.");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/leads");
  const sales = sidebar(page).getByRole("link", { name: "Sales", exact: true });
  const leads = sidebar(page).getByRole("link", { name: "Leads", exact: true });
  await expect(sales.locator("svg.lucide-trending-up")).toBeVisible();
  await expect(leads.locator("svg.lucide-inbox")).toBeVisible();
  await expectNoCrowding(sales);
  await expectNoCrowding(leads);
  // The sidebar is gone while editing (FLOW-538), so there is no icon to check there.
  await startEditing(page);
  await expect(sidebar(page)).toHaveCount(0);
  await cancelEditing(page);
  await expect(leads.locator("svg.lucide-inbox")).toBeVisible();
});

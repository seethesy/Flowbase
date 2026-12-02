import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";

// Admin live text editing (FLOW-240), against the real Worker and database.
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
// Phones show the sidebar as a drawer: open it to reach the labels, close it
// (its scrim covers the page) to reach the page and the header Save.
const drawerOpen = async (page: Page) => (await page.locator(".sidebar.mobile-open").count()) > 0;
const openNav = async (page: Page, isMobile: boolean) => {
  if (isMobile && !(await drawerOpen(page))) await page.getByRole("button", { name: "Open navigation" }).click();
  return sidebar(page);
};
const closeNav = async (page: Page, isMobile: boolean) => {
  if (isMobile && (await drawerOpen(page))) await page.getByRole("button", { name: "Close mobile navigation" }).click();
};
const editor = (page: Page) => page.getByRole("dialog", { name: "Edit text" });
const startEditing = async (page: Page) => {
  await page.getByRole("button", { name: "Edit screen text" }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
};

test("saves a sidebar label and an empty state for everyone (AC2, AC8)", async ({ page, browser, isMobile }) => {
  await page.goto("/#/venues");
  await expect(page.getByText("No records found")).toBeVisible();
  await startEditing(page);
  // A click on text inside a link edits it and does not navigate (AC8).
  await (await openNav(page, isMobile)).getByText("Sales", { exact: true }).click();
  // /venues opens Sales › Network on its Venues view (FLOW-340).
  await expect(page).toHaveURL(/#\/sales\/network\?view=venues$/);
  await editor(page).getByRole("textbox", { name: "Text" }).fill("Selling");
  await editor(page).getByRole("button", { name: "Done" }).click();
  await expect(sidebar(page).getByText("Selling", { exact: true })).toBeVisible();
  await closeNav(page, isMobile);
  await page.getByText("No records found").click();
  await editor(page).getByRole("textbox", { name: "Text" }).fill("<b>Nothing here yet</b>");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();

  // Another user sees the new wording, as plain text (AC7), and no pencil (AC1).
  // The new context takes the project's viewport, so phones open the drawer.
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/venues");
  await expect((await openNav(other, isMobile)).getByText("Selling", { exact: true })).toBeVisible();
  await expect(other.getByText("<b>Nothing here yet</b>")).toBeVisible();
  await expect(other.getByRole("button", { name: "Edit screen text" })).toHaveCount(0);
  await context.close();
});

test("Cancel discards every pending edit (AC3)", async ({ page, isMobile }) => {
  await page.goto("/#/venues");
  await startEditing(page);
  await (await openNav(page, isMobile)).getByText("Sales", { exact: true }).click();
  await editor(page).getByRole("textbox", { name: "Text" }).fill("Selling");
  await editor(page).getByRole("button", { name: "Done" }).click();
  await closeNav(page, isMobile);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  await expect((await openNav(page, isMobile)).getByText("Sales", { exact: true })).toBeVisible();
  await page.reload();
  await expect((await openNav(page, isMobile)).getByText("Sales", { exact: true })).toBeVisible();
});

test("asks Save, Discard or Stay before leaving with unsaved edits (AC4)", async ({ page, isMobile }) => {
  // In edit mode a click on a link's text edits it, so these clicks hit the icon.
  const go = async (heading: string) =>
    (await openNav(page, isMobile)).getByRole("link", { name: heading }).locator("svg").click();
  await page.goto("/#/venues");
  await startEditing(page);
  await page.getByText("No records found").click();
  await editor(page).getByRole("textbox", { name: "Text" }).fill("Nothing yet");
  await editor(page).getByRole("button", { name: "Done" }).click();
  const prompt = page.getByRole("dialog", { name: "Save your text changes?" });

  await go("Events");
  await prompt.getByRole("button", { name: "Stay" }).click();
  await expect(prompt).toBeHidden();
  // /venues opens Sales › Network on its Venues view (FLOW-340).
  await expect(page).toHaveURL(/#\/sales\/network\?view=venues$/);
  await closeNav(page, isMobile);
  await expect(page.getByText("Nothing yet")).toBeVisible();

  await go("Events");
  await prompt.getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/#\/events\/overview$/);
  await closeNav(page, isMobile);
  // Edit mode stays on across pages.
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();

  await (await openNav(page, isMobile)).getByText("Kitchen", { exact: true }).click();
  await editor(page).getByRole("textbox", { name: "Text" }).fill("Kitchen team");
  await go("Inventory");
  await prompt.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/#\/inventory$/);
  await expect((await openNav(page, isMobile)).getByText("Kitchen team", { exact: true })).toBeVisible();
  await page.goto("/#/venues");
  await expect(page.getByText("No records found")).toBeVisible();
});

// FLOW-457: live values show as chips; removing one is allowed, Insert value
// puts it back, and a value the text can't show is refused.
test("live values are chips that can be removed and put back (FLOW-457 AC1-AC3)", async ({ page }) => {
  await page.goto("/#/venues");
  await startEditing(page);
  // The left edge: the list label ("venues") is its own string at the end.
  await page.getByText(/^0–0 of 0/).click({ position: { x: 2, y: 4 } });
  const box = editor(page).getByRole("textbox", { name: "Text" });
  await expect(box).toHaveAttribute("data-text", "{first}–{last} of {total} {label}");
  await expect(box.locator("[data-placeholder]")).toHaveCount(4);
  await expect(box.locator("[data-placeholder='first']")).toHaveText(/first/);
  // AC1: remove two values; the screen shows the text without them.
  await box.getByRole("button", { name: "Remove first" }).click();
  await box.getByRole("button", { name: "Remove last" }).click();
  await expect(box).toHaveAttribute("data-text", "– of {total} {label}");
  await expect(editor(page).getByRole("alert")).toHaveCount(0);
  await editor(page).getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^– of 0/)).toBeVisible();

  // AC2: Insert value puts one back.
  await startEditing(page);
  await page.getByText(/^– of 0/).click({ position: { x: 2, y: 4 } });
  await editor(page).getByRole("button", { name: /Insert value/ }).click();
  await editor(page).getByRole("menuitem", { name: "first" }).click();
  await expect(box).toHaveAttribute("data-text", /\{first\}/);
  await expect(box.locator("[data-placeholder='first']")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  // AC3: a value typed by hand that the text can't show is refused.
  await box.fill("{foo} of {total} {label}");
  await expect(editor(page).getByRole("alert")).toHaveText("{foo} isn't a value this text can show");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await box.fill("{first}–{last} of {total} {label} shown");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
});

test("resets a saved string to its default (AC6)", async ({ page, isMobile }) => {
  await page.goto("/#/venues");
  await startEditing(page);
  await (await openNav(page, isMobile)).getByText("Sales", { exact: true }).click();
  await editor(page).getByRole("textbox", { name: "Text" }).fill("Selling");
  await editor(page).getByRole("button", { name: "Done" }).click();
  await closeNav(page, isMobile);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect((await openNav(page, isMobile)).getByText("Selling", { exact: true })).toBeVisible();
  await closeNav(page, isMobile);
  await startEditing(page);
  await (await openNav(page, isMobile)).getByText("Selling", { exact: true }).click();
  await editor(page).getByRole("button", { name: "Use original" }).click();
  await editor(page).getByRole("button", { name: "Done" }).click();
  await closeNav(page, isMobile);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  await page.reload();
  await expect((await openNav(page, isMobile)).getByText("Sales", { exact: true })).toBeVisible();
});

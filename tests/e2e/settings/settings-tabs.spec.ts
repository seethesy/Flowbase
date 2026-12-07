import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { eq } from "drizzle-orm";
import { browserDb } from "../database";
import { uiLayout } from "../../../worker/db/schema";
import { halfWidthAndMove } from "./page-grid-helpers";
import { saveAndExit, startEditing, phoneToggle } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";

test("Admin Settings tabs keep their URL and show only their own cards", async ({ page }) => {
  await page.goto("/#/settings");
  await expect(page.getByRole("heading", { name: "Business settings", level: 1 })).toHaveCount(1);
  // FLOW-626: Lists, Events, Inventory and Imports replace Records; FLOW-627: Connections.
  await expect(page.getByRole("tab")).toHaveText(["Company", "Staff", "Lists", "Events", "Inventory", "Imports", "Templates", "Connections", "History", "Navigation"]);
  const cards = page.locator("#record-panel section.panel h2");
  await expect(cards).toHaveText(["Company profile", "Email settings", "Defaults", "SMS settings"]);

  await page.getByRole("tab", { name: "Staff" }).click();
  await expect(page).toHaveURL(/view=staff/);
  // FLOW-471: Users and Roles & permissions are cards here.
  await expect(cards).toHaveText(["Invite a user", "Staff access", "Roles", "Areas", "Dashboard and custom cards", "Navigation", "Time tracking"]);
  await expect(page.getByRole("link", { name: "Staff directory" })).toHaveCount(0);

  // FLOW-626 AC1: each of Records' former cards is on exactly one tab.
  await page.getByRole("tab", { name: "Lists" }).click();
  await expect(page).toHaveURL(/view=lists/);
  await expect(cards).toHaveText(["Lists"]);
  await expect(page.getByRole("button", { name: "Fold Lists" })).toBeVisible();
  await page.getByRole("tab", { name: "Events" }).click();
  await expect(page).toHaveURL(/view=events/);
  await expect(cards).toHaveText(["Fields", "Event cards"]);
  await page.getByRole("tab", { name: "Inventory" }).click();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Inventory" })).toHaveAttribute("aria-selected", "true");
  await expect(cards).toHaveText(["Categories and types", "Locations", "Per-guest ratio defaults", "Pull list buffer", "Drink packages"]);
  const categories = await page.getByRole("heading", { name: "Categories and types", exact: true }).boundingBox();
  const ratios = await page.getByRole("heading", { name: "Per-guest ratio defaults", exact: true }).boundingBox();
  const drinks = await page.getByRole("heading", { name: "Drink packages", exact: true }).boundingBox();
  expect(ratios!.x).toBeGreaterThan(categories!.x + categories!.width);
  expect(Math.abs(ratios!.y - categories!.y)).toBeLessThan(5);
  expect(drinks!.y).toBeGreaterThan(categories!.y);
  await page.getByRole("tab", { name: "Imports" }).click();
  await expect(cards).toHaveText(["Imports", "Recent imports"]);
  await expect(page.getByRole("heading", { name: "Heading", exact: true })).toHaveCount(0);

  await page.getByRole("tab", { name: "History" }).click();
  await expect(cards).toHaveText(["Deleted records", "Archived roles", "Recent changes"]);
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Imports" })).toHaveAttribute("aria-selected", "true");
});

test("FLOW-626 AC3: old Records links open Lists, or the tab holding the card they name", async ({ page }) => {
  await page.goto("/#/settings?view=records");
  await expect(page).toHaveURL(/#\/settings\?view=lists$/);
  await expect(page.getByRole("tab", { name: "Lists" })).toHaveAttribute("aria-selected", "true");
  await page.goto("/#/settings?view=records&card=drink-packages");
  await expect(page).toHaveURL(/#\/settings\?view=inventory$/);
  await expect(page.getByRole("heading", { name: "Drink packages", exact: true })).toBeVisible();
  // The former Settings pages land on their card's tab.
  await page.goto("/#/settings/fields");
  await expect(page).toHaveURL(/#\/settings\?view=events$/);
  await page.goto("/#/settings/locations");
  await expect(page).toHaveURL(/#\/settings\?view=inventory$/);
  await page.goto("/#/settings/imports");
  await expect(page).toHaveURL(/#\/settings\?view=imports$/);
  // The Lists hint links to Locations on Inventory.
  await page.goto("/#/settings?view=lists");
  await page.locator("#record-panel").getByRole("link", { name: "Locations", exact: true }).click();
  await expect(page).toHaveURL(/#\/settings\?view=inventory$/);
});

test("FLOW-626: each new tab fits at 1280×800 with the editor open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const view of ["lists", "events", "inventory", "imports"]) {
    await page.goto(`/#/settings?view=${view}`);
    await startEditing(page);
    const panel = page.locator("#record-panel");
    await expect(panel.locator("section.panel").first()).toBeVisible();
    for (const card of await panel.locator("section.panel h2").all()) await expect(card).toBeVisible();
    await expectNoCrowding(page.getByRole("tablist").first());
    await page.getByRole("toolbar", { name: "Page editor" }).getByRole("button", { name: "Cancel", exact: true }).click();
  }
});

test("staff sees Company and Staff and an inaccessible view falls back", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const staff = seedUsers.find((user) => user.role === "staff")!;
    await mockBrowserAuth(page, { userId: staff.id });
    await page.goto("/#/settings?view=records");
    await expect(page.getByRole("tab")).toHaveText(["Company", "Staff"]);
    await expect(page.getByRole("tab", { name: "Company" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Email settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Company profile" })).toHaveCount(0);
    await page.getByRole("tab", { name: "Staff" }).click();
    await expect(page.getByRole("heading", { name: "Time tracking" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Staff access" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("moving a Company card saves only the Company layout", async ({ page }) => {
  await page.goto("/#/settings?view=staff");
  await startEditing(page);
  await (await phoneToggle(page, "Time tracking")).click();
  await saveAndExit(page);
  const staffBefore = await browserDb((db) => db.select().from(uiLayout).where(eq(uiLayout.pageKey, "settings.staff")));
  expect(staffBefore).toHaveLength(1);

  await page.getByRole("tab", { name: "Company" }).click();
  await startEditing(page);
  await halfWidthAndMove(page, "settings.company", "Company");
  await saveAndExit(page);
  const company = await browserDb((db) => db.select().from(uiLayout).where(eq(uiLayout.pageKey, "settings.company")));
  const staffAfter = await browserDb((db) => db.select().from(uiLayout).where(eq(uiLayout.pageKey, "settings.staff")));
  expect(company).toHaveLength(1);
  expect(staffAfter[0].layout).toEqual(staffBefore[0].layout);
});

test("Company profile, defaults and Email settings still save from their tab", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByLabel("Company name *").fill("Example Catering");
  await page.getByRole("button", { name: "Save company profile" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Company profile saved." })).toBeVisible();
  await page.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Defaults saved." })).toBeVisible();
  // FLOW-473: SMS settings save on their own.
  await page.getByLabel("Monthly SMS cap").fill("321");
  await page.getByRole("button", { name: "Save SMS settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "SMS settings saved." })).toBeVisible();
  await page.getByRole("button", { name: "Save notification settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notification settings saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Company name *")).toHaveValue("Example Catering");
  await expect(page.getByLabel("Monthly SMS cap")).toHaveValue("321");
});

test("saving Defaults keeps unsaved SMS edits and the saved cap (FLOW-473 AC4)", async ({ page }) => {
  await page.goto("/#/settings");
  const cap = page.getByLabel("Monthly SMS cap");
  const saved = await cap.inputValue();
  await cap.fill("77");
  await page.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Defaults saved." })).toBeVisible();
  // The SMS card's draft is still there, and the save didn't write it.
  await expect(cap).toHaveValue("77");
  await page.reload();
  await expect(page.getByLabel("Monthly SMS cap")).toHaveValue(saved);
});

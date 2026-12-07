import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { eq } from "drizzle-orm";
import { browserDb } from "../database";
import { uiLayout } from "../../../worker/db/schema";
import { halfWidthAndMove } from "./page-grid-helpers";
import { saveAndExit, startEditing, phoneToggle } from "../live-edit";

test("Admin Settings tabs keep their URL and show only their own cards", async ({ page }) => {
  await page.goto("/#/settings");
  await expect(page.getByRole("heading", { name: "Business settings", level: 1 })).toHaveCount(1);
  await expect(page.getByRole("tab")).toHaveText(["Company", "Staff", "Records", "Templates", "History", "Navigation"]);
  const cards = page.locator("#record-panel section.panel h2");
  await expect(cards).toHaveText(["Company profile", "Email settings", "Defaults", "SMS settings"]);

  await page.getByRole("tab", { name: "Staff" }).click();
  await expect(page).toHaveURL(/view=staff/);
  // FLOW-471: Users and Roles & permissions are cards here.
  await expect(cards).toHaveText(["Invite a user", "Staff access", "Roles", "Areas", "Dashboard and custom cards", "Navigation", "Time tracking"]);
  await expect(page.getByRole("link", { name: "Staff directory" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Records" }).click();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Records" })).toHaveAttribute("aria-selected", "true");
  // FLOW-472: two columns, then Drink packages (FLOW-484) and Imports full width.
  // FLOW-483: Event cards sits under the per-guest ratios and pull-list buffer.
  await expect(cards).toHaveText(["Lists", "Per-guest ratio defaults", "Pull list buffer", "Event cards", "Fields", "Categories and types", "Locations", "Drink packages", "Imports", "Recent imports"]);
  const lists = await page.getByRole("heading", { name: "Lists", exact: true }).boundingBox();
  const fields = await page.getByRole("heading", { name: "Fields", exact: true }).boundingBox();
  const imports = await page.getByRole("heading", { name: "Imports", exact: true }).boundingBox();
  expect(fields!.x).toBeGreaterThan(lists!.x + lists!.width);
  expect(Math.abs(fields!.y - lists!.y)).toBeLessThan(5);
  expect(imports!.y).toBeGreaterThan(lists!.y);
  await expect(page.getByRole("heading", { name: "Heading", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Fold Lists" })).toBeVisible();

  await page.getByRole("tab", { name: "History" }).click();
  await expect(cards).toHaveText(["Deleted records", "Archived roles", "Recent changes"]);
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Records" })).toHaveAttribute("aria-selected", "true");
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

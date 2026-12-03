import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { eq } from "drizzle-orm";
import { browserDb } from "../database";
import { uiLayout } from "../../../worker/db/schema";
import { halfWidthAndDown } from "./page-grid-helpers";

test("Admin Settings tabs keep their URL and show only their own cards", async ({ page }) => {
  await page.goto("/#/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toHaveCount(1);
  await expect(page.getByRole("tab")).toHaveText(["Company", "Staff", "Records", "History"]);
  const cards = page.locator("#record-panel section.panel h2");
  await expect(page.locator('[data-page-layout="settings.company"]')).toBeVisible();
  await expect(cards).toHaveText(["Company profile", "Email settings", "Defaults"]);

  await page.getByRole("tab", { name: "Staff" }).click();
  await expect(page).toHaveURL(/view=staff/);
  await expect(page.locator('[data-page-layout="settings.staff"]')).toBeVisible();
  await expect(cards).toHaveText(["Time tracking", "Staff access"]);
  await expect(page.getByRole("link", { name: "Staff directory" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Records" }).click();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Records" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('[data-page-layout="settings.records"]')).toBeVisible();
  await expect(cards).toHaveText(["Lists", "Records"]);
  await expect(page.getByRole("heading", { name: "Heading", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Fold Lists" })).toBeVisible();

  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.locator('[data-page-layout="settings.history"]')).toBeVisible();
  await expect(cards).toHaveText(["Recent changes", "Deleted records"]);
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
  await page.getByRole("button", { name: "Edit screen text" }).click();
  await page.getByRole("button", { name: "Hide on phone: Time tracking" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const staffBefore = await browserDb((db) => db.select().from(uiLayout).where(eq(uiLayout.pageKey, "settings.staff")));

  await page.getByRole("tab", { name: "Company" }).click();
  await page.getByRole("button", { name: "Edit screen text" }).click();
  await halfWidthAndDown(page, "settings.company", "Company");
  await page.getByRole("button", { name: "Save", exact: true }).click();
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
  await page.getByRole("button", { name: "Save notification settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Notification settings saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Company name *")).toHaveValue("Example Catering");
});

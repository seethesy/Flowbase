import { eq } from "drizzle-orm";
import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { browserDb } from "../database";
import { choose } from "../dropdown";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";

// FLOW-391 on the real Worker and database: the Admin arranges the Staff
// table's filters in live edit, saved in the page layout for everyone.
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
const pending = seedUsers.find((user) => user.role === "kitchen_staff")!;

// A row by its member's name (the name cell is an inline editor for Admin).
const rowOf = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("row", { name: new RegExp(name.replace(/[()]/g, "\\$&")) });
const filtersBar = (page: import("@playwright/test").Page) => page.locator(".filter-bar").first();

test("Admin adds an Account status filter and hides Has a car; everyone gets them and the table filters (FLOW-391 AC1)", async ({
  page,
  browser,
}) => {
  await browserDb(async (db) => {
    await db.update(s.users).set({ status: "pending" }).where(eq(s.users.id, pending.id));
  });
  await page.goto("/#/staff");
  await expect(filtersBar(page).getByLabel("Has a car", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Edit screen text" }).click();
  await page.getByRole("button", { name: /^Edit filters of staff\.staff-directory/ }).click();
  const editor = page.getByRole("dialog", { name: "Filters" });
  await choose(editor.getByLabel("Add filter", { exact: true }), "status");
  await editor.getByRole("button", { name: "Hide Has a car filter" }).click();
  // The added filter moves to the front.
  for (let i = 0; i < 5; i += 1) {
    const up = editor.getByRole("button", { name: "Move Account status filter up" });
    if (await up.isDisabled()) break;
    await up.click();
  }
  await editor.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();

  await expect(filtersBar(page).getByLabel("Has a car", { exact: true })).toHaveCount(0);
  const status = filtersBar(page).getByLabel("Account status", { exact: true });
  await expect(status).toBeVisible();
  // A pending member is inactive: show them, then filter to Pending. (The
  // table shows 8 rows a page, so the check is on the filtered rows.)
  await page.getByLabel("Show inactive", { exact: true }).check();
  await choose(status, ["pending"]);
  await expect(rowOf(page, pending.name)).toBeVisible();
  await expect(rowOf(page, salesperson.name)).toHaveCount(0);

  // Another user gets the same filters.
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/staff");
  await expect(filtersBar(other).getByLabel("Account status", { exact: true })).toBeVisible();
  await expect(filtersBar(other).getByLabel("Has a car", { exact: true })).toHaveCount(0);
  await context.close();
});

test("Reset page layout brings the code's filters back (FLOW-391 AC2)", async ({ page }) => {
  await page.goto("/#/staff");
  await page.getByRole("button", { name: "Edit screen text" }).click();
  await page.getByRole("button", { name: /^Edit filters of staff\.staff-directory/ }).click();
  const editor = page.getByRole("dialog", { name: "Filters" });
  await choose(editor.getByLabel("Add filter", { exact: true }), "status");
  await editor.getByRole("button", { name: "Hide Has a car filter" }).click();
  await editor.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(filtersBar(page).getByLabel("Has a car", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Edit screen text" }).click();
  await page.getByRole("button", { name: "Reset page layout", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Reset page layout?" }).getByRole("button", { name: "Reset" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  await expect(filtersBar(page).getByLabel("Has a car", { exact: true })).toBeVisible();
  await expect(filtersBar(page).getByLabel("Account status", { exact: true })).toHaveCount(0);
});

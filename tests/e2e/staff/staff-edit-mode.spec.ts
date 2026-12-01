import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { browserDb } from "../database";
import { choose } from "../dropdown";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";

// FLOW-407: the staff directory is read-only; every change is made in the
// staff page's in-place Edit mode, on the real Worker and database.
const staffUser = seedUsers.find((user) => user.role === "staff")!;

async function addRobin() {
  const [row] = await browserDb((db) =>
    db.insert(s.users).values({
      email: "",
      name: "Robin Driver",
      mobile: "202-555-7714",
      role: "part_time_staff",
      status: "active",
      hasAccount: false,
    }).returning({ id: s.users.id }),
  );
  return row.id;
}
const robinRow = (page: Page) => page.getByRole("row", { name: /Robin Driver/ });
async function findRobin(page: Page) {
  await page.goto("/#/staff");
  // The directory shows 8 rows a page; search so Robin is on the first.
  await page.getByPlaceholder("Search name or email…").fill("Robin");
  await expect(robinRow(page)).toBeVisible();
}

test("no directory cell turns into an input, for Admin or Staff; the row opens the page (AC1)", async ({ page, browser }) => {
  const id = await addRobin();
  await findRobin(page);
  // No cell is an inline editor (FLOW-407): none has the editor's trigger.
  await expect(page.locator("tbody .table-edit-trigger")).toHaveCount(0);
  await robinRow(page).getByRole("cell").last().dblclick();
  await expect(page).toHaveURL(new RegExp(`#/staff/${id}$`));
  await expect(page.locator(".table-edit-input")).toHaveCount(0);

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: staffUser.id });
  await other.goto("/#/staff");
  await other.getByPlaceholder("Search name or email…").fill(staffUser.email);
  await expect(other.getByRole("row", { name: new RegExp(staffUser.name.replace(/[()]/g, "\\$&")) })).toBeVisible();
  await expect(other.locator("tbody .table-edit-trigger")).toHaveCount(0);
  await context.close();
});

test("an Admin changes positions, drives and notes on the staff page; the directory shows them (AC2)", async ({ page }) => {
  const id = await addRobin();
  await page.goto(`/#/staff/${id}`);
  await expect(page.getByRole("heading", { name: "Robin Driver" })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("checkbox", { name: "Server", exact: true }).check();
  await choose(page.getByLabel("Drives", { exact: true }), { label: "Yes" });
  await page.getByLabel("Notes", { exact: true }).fill("Great with VIP guests");
  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/staff/${id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const body = (await (await saved).request().postDataJSON()) as Record<string, unknown>;
  expect(body).toMatchObject({ positions: ["Server"], drives: true, notes: "Great with VIP guests" });
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await expect(page.getByText("Great with VIP guests")).toBeVisible();

  await findRobin(page);
  await expect(robinRow(page).locator(".staff-position-chips .badge")).toHaveText(["Server"]);
  const headers = await page.getByRole("columnheader").allTextContents();
  await expect(robinRow(page).getByRole("cell").nth(headers.findIndex((text) => text.trim() === "Drives"))).toHaveText("Yes");
});

test("a Staff user editing their own page changes only their phone, secondary email and SMS consent (AC3)", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await mockBrowserAuth(page, { userId: staffUser.id });
  await page.goto(`/#/staff/${staffUser.id}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Mobile", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Text me work updates/ })).toBeEnabled();
  for (const label of ["Name", "Address", "Notes", "Drives", "Has a car", "Role", "Account status"])
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  // Positions show as read-only checks.
  await expect(page.getByRole("checkbox", { name: "Server", exact: true })).toBeDisabled();

  await page.getByLabel("Mobile", { exact: true }).fill("202-555-0177");
  await page.getByRole("checkbox", { name: /Text me work updates/ }).check();
  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/staff/${staffUser.id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const response = await saved;
  expect(response.ok()).toBeTruthy();
  expect(Object.keys(response.request().postDataJSON() as object).sort()).toEqual(["mobile", "secondaryEmail", "smsConsent"]);
  await context.close();
});

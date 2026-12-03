import type { Page } from "@playwright/test";
import { databaseTest, test, expect, mockBrowserAuth, signedInUser } from "../auth-fixture";
import { chairs, fallGala, juniper } from "../fixtures";
import { browserDb, seedInventory, seedRecords } from "../database";
import { choose } from "../dropdown";
import { seedUsers } from "../../../worker/db/seed";
import * as s from "../../../worker/db/schema";

const chafingDish = () => ({ ...chairs(), id: "e0000000-0000-4000-8000-000000000478", code: "CD-478", name: "Chafing dish", subtype: "equipment" });
const row = (page: Page, name: string) =>
  page.locator(".pull-lines > li", { has: page.locator(".pull-item", { hasText: name }) });
const items = (page: Page) => page.locator(".pull-lines .pull-item");

async function openPullList(page: Page) {
  await page.goto(`/#/events/${fallGala().id}`);
  await page.getByRole("heading", { name: "Pull list" }).first().scrollIntoViewIfNeeded();
}

async function seedList(lines: Partial<typeof s.pullListLines.$inferInsert>[]) {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedInventory({ items: [chairs(), chafingDish()] });
  await browserDb(async (db) => {
    const [list] = await db.insert(s.pullLists).values({ eventId: fallGala().id }).returning();
    if (lines.length)
      await db.insert(s.pullListLines).values(lines.map((line) => ({ pullListId: list.id, group: "kitchen_equipment", name: "", ...line })));
  });
}

// FLOW-478 AC1: the search bar filters lines by item name or notes across groups.
test("searches the pull list by item name or notes and shows everything again when cleared", async ({ page }) => {
  await seedList([
    { group: "kitchen_equipment", itemId: chafingDish().id, name: "Chafing dish", quantity: 4 },
    { group: "kitchen_equipment", itemId: chairs().id, name: "Chiavari Chair", quantity: 40 },
    { group: "decor", name: "Synthetic vases", quantity: 2, notes: "near the chafers" },
  ]);
  await openPullList(page);
  const headings = page.locator(".pull-group .pull-group-head h3");
  const search = page.getByRole("searchbox", { name: "Search the pull list" });
  await search.fill("chaf");
  await expect(items(page)).toHaveText(["Chafing dish", "Synthetic vases"]);
  await expect(headings).toHaveText(["Kitchen equipment", "Decor"]);
  await search.fill("no such thing");
  await expect(page.getByText("No lines match.")).toBeVisible();
  await search.fill("");
  await expect(headings).toHaveText(["Kitchen equipment", "Decor", "Supplies"]);
  await expect(items(page)).toHaveCount(3);
});

// FLOW-478 AC2: the check crosses a line off in place, sets Pulled, and unchecks to To pull.
test("checks a line off in place and keeps it after a reload", async ({ page }) => {
  await seedList([{ itemId: chairs().id, name: "Chiavari Chair", quantity: 40 }]);
  await openPullList(page);
  const check = page.getByRole("button", { name: "Cross off Chiavari Chair" });
  await check.click();
  await expect(check).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Chiavari Chair")).toHaveAttribute("data-checked", "true");
  await expect(row(page, "Chiavari Chair").locator(".pull-item")).toHaveCSS("text-decoration-line", "line-through");
  await expect.poll(() => browserDb(async (db) => (await db.select().from(s.pullListLines))[0].status)).toBe("pulled");
  await page.reload();
  await expect(check).toHaveAttribute("aria-pressed", "true");
  await expect(check).toHaveAttribute("title", /Pulled by Test Admin/);
  await check.click();
  await expect(check).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => browserDb(async (db) => (await db.select().from(s.pullListLines))[0].status)).toBe("to_pull");
});

// FLOW-478 AC3 and AC4: the type-ahead add row, and a typed name that isn't linked.
test("adds lines from the type-ahead add row with the keyboard and flags a typed name", async ({ page }) => {
  await seedList([]);
  await openPullList(page);
  await choose(page.getByRole("combobox", { name: "Category" }), { label: "Decor" });
  await page.getByLabel("New line quantity").fill("4");
  await page.keyboard.press("Tab");
  await page.keyboard.type("chaf");
  await expect(page.getByRole("listbox", { name: "Inventory items" }).getByRole("option")).toHaveText([/^Chafing dish/]);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: "New line item" })).toHaveValue("Chafing dish");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("New line notes")).toBeFocused();
  await page.keyboard.type("spare fuel");
  await page.keyboard.press("Enter");
  // The Category the person chose wins over the item's group.
  await expect(page.locator('.pull-group[data-group="decor"] .pull-item')).toHaveText(["Chafing dish"]);
  await expect(page.getByLabel("Notes for Chafing dish")).toHaveValue("spare fuel");
  await expect(page.getByLabel("Quantity of Chafing dish")).toHaveValue("4");
  await expect(page.getByLabel("New line quantity")).toBeFocused();

  // AC4: a typed name that isn't picked is added with a yellow warning.
  await page.getByRole("combobox", { name: "New line item" }).fill("Balloon arch kit");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // A typed line with no quantity has two warnings: no quantity and not linked.
  const warning = row(page, "Balloon arch kit").locator('[data-warning="unlinked"] .pull-warn-icon');
  await expect(warning).toHaveCount(1);
  await warning.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Not linked to an Inventory item, so its stock isn't checked or held.");
  await expect(row(page, "Chafing dish").locator(".pull-warn-icon")).toHaveCount(0);
});

// FLOW-478 AC5 and AC6: a line with no quantity shows the yellow icon, not a
// highlighted row; the ⋯ menu holds the line's other details.
test("flags a line with no quantity with the yellow icon and edits details from the ⋯ menu", async ({ page }) => {
  await seedList([
    { group: "kitchen_equipment", name: "Synthetic napkins", quantity: null },
    { group: "kitchen_equipment", itemId: chairs().id, name: "Chiavari Chair", quantity: 40 },
  ]);
  await openPullList(page);
  const napkins = row(page, "Synthetic napkins");
  // No quantity and not linked.
  await expect(napkins.locator("[data-warning]")).toHaveCount(2);
  await expect(napkins).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await napkins.locator('[data-warning="tbd"] .pull-warn-icon').focus();
  await expect(page.getByRole("tooltip")).toHaveText("No quantity yet (TBD).");
  await expect(page.getByText("1 line needs a quantity.")).toBeVisible();

  await expect(page.getByRole("combobox", { name: "Section of Chiavari Chair" })).toHaveCount(0);
  await page.getByRole("button", { name: "More for Chiavari Chair" }).click();
  const details = page.getByRole("group", { name: "Details of Chiavari Chair" });
  await choose(details.getByRole("combobox", { name: "Section of Chiavari Chair" }), { label: "Warehouse" });
  await expect(details.getByRole("combobox", { name: "Section of Chiavari Chair" })).toHaveText(/Warehouse/);
  await details.getByLabel("Unload Chiavari Chair at").fill("Buffet");
  await details.getByLabel("Unload Chiavari Chair at").blur();
  await details.getByLabel("Setup day for Chiavari Chair").check();
  await choose(details.getByRole("combobox", { name: "Status of Chiavari Chair" }), "loaded");
  await expect(page.getByRole("button", { name: "Cross off Chiavari Chair" })).toHaveAttribute("aria-pressed", "true");
  await choose(details.getByRole("combobox", { name: "Group of Chiavari Chair" }), { label: "Decor" });
  await expect(page.locator('.pull-group[data-group="decor"] .pull-item')).toHaveText(["Chiavari Chair"]);
  await expect.poll(() => browserDb(async (db) => {
    const line = (await db.select().from(s.pullListLines)).find((l) => l.name === "Chiavari Chair")!;
    return { unload: line.unload, setupDay: line.setupDay, status: line.status, group: line.group, section: line.sectionId !== null };
  })).toEqual({ unload: "Buffet", setupDay: true, status: "loaded", group: "decor", section: true });
  // The row remounted in its new group, so the menu starts closed.
  await page.getByRole("button", { name: "More for Chiavari Chair" }).click();
  await page.getByRole("group", { name: "Details of Chiavari Chair" }).getByRole("button", { name: "Remove Chiavari Chair" }).click();
  await expect(row(page, "Chiavari Chair")).toHaveCount(0);
});

// FLOW-440: add a custom group, move lines into it, move it to the top, hide a
// group and bring it back. The layout is saved per event.
test("adds, reorders and hides pull list groups and keeps them after a reload", async ({ page }) => {
  await seedList([
    { group: "kitchen_equipment", name: "Synthetic napkins", quantity: 10 },
    { group: "kitchen_equipment", name: "Synthetic tablecloths", quantity: 4 },
    { group: "decor", name: "Synthetic vases", quantity: 2 },
  ]);
  await openPullList(page);
  const headings = page.locator(".pull-group .pull-group-head h3");
  await expect(headings).toHaveText(["Kitchen equipment", "Decor", "Supplies"]);
  const moveTo = async (name: string, group: string) => {
    await page.getByRole("button", { name: `More for ${name}` }).click();
    await choose(page.getByRole("combobox", { name: `Group of ${name}` }), { label: group });
  };

  // AC1: add Linens, move two lines into it, move it to the top.
  await page.getByLabel("New group name").fill("Linens");
  await page.getByRole("button", { name: "Add group" }).click();
  await expect(headings).toHaveText(["Kitchen equipment", "Decor", "Supplies", "Linens"]);
  await moveTo("Synthetic napkins", "Linens");
  await expect(page.locator('.pull-group:has(h3:text-is("Linens")) .pull-item')).toHaveText(["Synthetic napkins"]);
  await moveTo("Synthetic tablecloths", "Linens");
  await expect(page.locator('.pull-group:has(h3:text-is("Linens")) .pull-item')).toHaveText(["Synthetic napkins", "Synthetic tablecloths"]);
  for (let step = 0; step < 3; step += 1) {
    await page.getByRole("button", { name: "Move Linens up" }).click();
    await expect(headings.nth(2 - step)).toHaveText("Linens");
  }
  await page.reload();
  await expect(headings).toHaveText(["Linens", "Kitchen equipment", "Decor", "Supplies"]);

  // AC2: hide Decor; "Show hidden (1)" brings it back.
  await page.getByRole("button", { name: "Hide Decor" }).click();
  await expect(headings).toHaveText(["Linens", "Kitchen equipment", "Supplies"]);
  await expect(items(page).filter({ hasText: "Synthetic vases" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show hidden (1)" }).click();
  await expect(page.locator(".pull-group[data-hidden] h3")).toContainText("Decor");
  await page.getByRole("button", { name: "Show Decor" }).click();
  await expect(headings).toHaveText(["Linens", "Kitchen equipment", "Decor", "Supplies"]);
  await expect(page.getByRole("button", { name: /Show hidden/ })).toHaveCount(0);
});

// FLOW-479 AC5: the Admin keeps every FLOW-478 control.
test("gives the Admin the group tools, schedule, Regenerate and ⋯ details", async ({ page }) => {
  await seedList([{ itemId: chairs().id, name: "Chiavari Chair", quantity: 40, createdBy: seedUsers[1].id }]);
  await openPullList(page);
  await expect(page.getByRole("button", { name: "Regenerate pull list" })).toBeVisible();
  await expect(page.getByLabel("New group name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide Decor" })).toBeVisible();
  await expect(page.getByText("Start pulling (date)")).toBeVisible();
  await expect(page.getByLabel("Quantity of Chiavari Chair")).toBeEditable();
  await expect(page.getByLabel("Notes for Chiavari Chair")).toBeEditable();
  await page.getByRole("button", { name: "More for Chiavari Chair" }).click();
  await expect(page.getByRole("button", { name: "Remove Chiavari Chair" })).toBeVisible();
});

// FLOW-479 AC1, AC2 and AC4: a Sales Manager with Events write gets the Staff
// view: search, check and add lines, and remove only their own unchecked lines.
databaseTest("gives other staff the simple view: search, check, add and remove their own unchecked lines", async ({ page }) => {
  const manager = seedUsers.find((u) => u.role === "sales_manager")!;
  await seedList([
    { group: "kitchen_equipment", itemId: chairs().id, name: "Chiavari Chair", quantity: 40, sourceKey: "line:chairs" },
    { group: "decor", name: "Synthetic vases", quantity: 2, createdBy: signedInUser.id },
  ]);
  await mockBrowserAuth(page, { userId: manager.id });
  await openPullList(page);

  await expect(page.getByRole("button", { name: "Cross off Chiavari Chair" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Regenerate pull list/ })).toHaveCount(0);
  await expect(page.getByLabel("New group name")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Move|Hide|Show|Drag) / })).toHaveCount(0);
  await expect(page.getByText("Start pulling (date)")).toHaveCount(0);
  await expect(page.getByLabel("Quantity of Chiavari Chair")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search the pull list" }).fill("vases");
  await expect(items(page)).toHaveText(["Synthetic vases"]);
  await page.getByRole("searchbox", { name: "Search the pull list" }).fill("");

  // Check a line; add a picked item and a typed name.
  await page.getByRole("button", { name: "Cross off Chiavari Chair" }).click();
  await expect(page.getByRole("button", { name: "Cross off Chiavari Chair" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("combobox", { name: "New line item" }).fill("chaf");
  await expect(page.getByRole("option", { name: /Chafing dish/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(row(page, "Chafing dish")).toHaveCount(1);
  await page.getByRole("combobox", { name: "New line item" }).fill("Balloon arch kit");
  await page.keyboard.press("Enter");
  await expect(row(page, "Balloon arch kit").locator('[data-warning="unlinked"]')).toHaveCount(1);

  // AC2: their checked line and others' lines have no remove control; their
  // unchecked line does.
  await page.getByRole("button", { name: "Cross off Chafing dish" }).click();
  await expect(page.getByRole("button", { name: "Cross off Chafing dish" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Remove Chafing dish" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Chiavari Chair" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Synthetic vases" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove Balloon arch kit" }).click();
  await expect(row(page, "Balloon arch kit")).toHaveCount(0);
});

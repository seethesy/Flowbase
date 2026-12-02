import { test, expect } from "../auth-fixture";
import { chairs, fallGala, juniper } from "../fixtures";
import { browserDb, seedInventory, seedRecords } from "../database";
import { choose, optionTexts } from "../dropdown";
import * as s from "../../../worker/db/schema";

// FLOW-378: pull list lines are picked from the current Inventory List, or typed
// as free text for something not in it. Free-text lines aren't flagged.
test("adds a pull line from the Inventory List and one typed as free text", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedInventory({ items: [chairs()] });
  await browserDb(async (db) => {
    await db.insert(s.pullLists).values({ eventId: fallGala().id });
  });
  await page.goto(`/#/events/${fallGala().id}`);
  await page.getByRole("heading", { name: "Pull list" }).first().scrollIntoViewIfNeeded();
  // AC1: the picker offers the inventory items.
  const picker = page.getByRole("combobox", { name: "New line item" });
  await expect.poll(() => optionTexts(picker)).toEqual(["Choose an item", "Chiavari Chair"]);
  await choose(picker, { label: "Chiavari Chair" });
  await page.getByLabel("New line quantity").fill("40");
  await page.getByRole("button", { name: "Add line" }).click();
  await expect(page.locator(".pull-lines .pull-name strong", { hasText: "Chiavari Chair" })).toHaveCount(1);
  // The free-text box is still there for things not in the list.
  await page.getByLabel("New line name").fill("Synthetic bowls");
  await page.getByRole("button", { name: "Add line" }).click();
  await expect(page.locator(".pull-lines .pull-name strong", { hasText: "Synthetic bowls" })).toHaveCount(1);
  await expect(page.getByText("Not in inventory")).toHaveCount(0);
});

// FLOW-440: add a custom group, move lines into it, move it to the top, hide a
// group and bring it back. The layout is saved per event.
test("adds, reorders and hides pull list groups and keeps them after a reload", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedInventory({ items: [chairs()] });
  await browserDb(async (db) => {
    const [list] = await db.insert(s.pullLists).values({ eventId: fallGala().id }).returning();
    await db.insert(s.pullListLines).values([
      { pullListId: list.id, group: "kitchen_equipment", name: "Synthetic napkins", quantity: 10 },
      { pullListId: list.id, group: "kitchen_equipment", name: "Synthetic tablecloths", quantity: 4 },
      { pullListId: list.id, group: "decor", name: "Synthetic vases", quantity: 2 },
    ]);
  });
  await page.goto(`/#/events/${fallGala().id}`);
  await page.getByRole("heading", { name: "Pull list" }).first().scrollIntoViewIfNeeded();
  const headings = page.locator(".pull-group .pull-group-head h3");
  await expect(headings).toHaveText(["Kitchen equipment", "Decor", "Supplies"]);

  // AC1: add Linens, move two lines into it, move it to the top.
  await page.getByLabel("New group name").fill("Linens");
  await page.getByRole("button", { name: "Add group" }).click();
  await expect(headings).toHaveText(["Kitchen equipment", "Decor", "Supplies", "Linens"]);
  await choose(page.getByRole("combobox", { name: "Group of Synthetic napkins" }), { label: "Linens" });
  await expect(page.locator('.pull-group:has(h3:text-is("Linens")) .pull-name strong')).toHaveText(["Synthetic napkins"]);
  await choose(page.getByRole("combobox", { name: "Group of Synthetic tablecloths" }), { label: "Linens" });
  await expect(page.locator('.pull-group:has(h3:text-is("Linens")) .pull-name strong')).toHaveText(["Synthetic napkins", "Synthetic tablecloths"]);
  for (let step = 0; step < 3; step += 1) {
    await page.getByRole("button", { name: "Move Linens up" }).click();
    await expect(headings.nth(2 - step)).toHaveText("Linens");
  }
  await page.reload();
  await expect(headings).toHaveText(["Linens", "Kitchen equipment", "Decor", "Supplies"]);

  // AC2: hide Decor; "Show hidden (1)" brings it back.
  await page.getByRole("button", { name: "Hide Decor" }).click();
  await expect(headings).toHaveText(["Linens", "Kitchen equipment", "Supplies"]);
  await expect(page.locator(".pull-group .pull-name strong", { hasText: "Synthetic vases" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show hidden (1)" }).click();
  await expect(page.locator(".pull-group[data-hidden] h3")).toContainText("Decor");
  await page.getByRole("button", { name: "Show Decor" }).click();
  await expect(headings).toHaveText(["Linens", "Kitchen equipment", "Decor", "Supplies"]);
  await expect(page.getByRole("button", { name: /Show hidden/ })).toHaveCount(0);
});

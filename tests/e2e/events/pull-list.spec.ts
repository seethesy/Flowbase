import { test, expect } from "../auth-fixture";
import { chairs, fallGala, juniper } from "../fixtures";
import { browserDb, seedInventory, seedRecords } from "../database";
import { choose, optionTexts } from "../dropdown";
import * as s from "../../../worker/db/schema";

// FLOW-378: pull list lines come from the current Inventory List. There is no
// free-text entry, and older free-text lines are flagged until an item replaces them.
test("adds a pull line from the Inventory List and flags an older free-text line", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedInventory({ items: [chairs()] });
  await browserDb(async (db) => {
    const [list] = await db.insert(s.pullLists).values({ eventId: fallGala().id }).returning();
    await db.insert(s.pullListLines).values({ pullListId: list.id, group: "decor", name: "Synthetic bowls", quantity: 3 });
  });
  await page.goto(`/#/events/${fallGala().id}`);
  await page.getByRole("heading", { name: "Pull list" }).first().scrollIntoViewIfNeeded();
  // AC3: the older free-text line is flagged.
  await expect(page.locator(".pull-not-in-inventory")).toHaveText("Not in inventory, pick an item");
  // AC1: no free-text box; the picker only offers inventory items.
  await expect(page.getByLabel("New line name")).toHaveCount(0);
  const picker = page.getByRole("combobox", { name: "New line item" });
  await expect.poll(() => optionTexts(picker)).toEqual(["Choose an item", "Chiavari Chair"]);
  await choose(picker, { label: "Chiavari Chair" });
  await page.getByLabel("New line quantity").fill("40");
  await page.getByRole("button", { name: "Add line" }).click();
  await expect(page.locator(".pull-lines .pull-name strong", { hasText: "Chiavari Chair" })).toHaveCount(1);
  // Picking an item for the flagged line clears the flag.
  await choose(page.getByRole("combobox", { name: "Inventory item for Synthetic bowls" }), { label: "Chiavari Chair" });
  await expect(page.locator(".pull-not-in-inventory")).toHaveCount(0);
  await expect(page.locator(".pull-lines .pull-name strong", { hasText: "Chiavari Chair" })).toHaveCount(2);
});

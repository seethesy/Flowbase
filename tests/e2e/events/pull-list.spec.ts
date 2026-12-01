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

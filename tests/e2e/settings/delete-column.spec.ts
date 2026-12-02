import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { consumable } from "../fixtures";
import { seedInventory } from "../database";

// FLOW-425 against the real Worker and database: an Admin adds the Delete
// column to Kitchen › Ingredients; a row's trash button asks, deletes (restorable
// from Settings › Archived) and never opens the row; a role that can't delete
// ingredients gets no Delete column; a refused delete shows the reason.
const kitchenStaff = seedUsers.find((user) => user.role === "kitchen_staff")!;

const edit = (page: Page) => page.getByRole("button", { name: "Edit screen text" }).click();
const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
};

async function addDeleteColumn(page: Page) {
  await page.goto("/#/kitchen/ingredients");
  await expect(page.getByText("Synthetic flour").first()).toBeVisible();
  await edit(page);
  await page.getByRole("button", { name: "Columns" }).click();
  const picker = page.getByRole("dialog", { name: "Columns" });
  await picker.getByRole("checkbox", { name: "Show Delete", exact: true }).click();
  await picker.getByRole("button", { name: "Done" }).click();
  await save(page);
  await expect(page.getByRole("columnheader", { name: "Delete", exact: true })).toBeVisible();
}

test("adds Delete to Kitchen › Ingredients; a row's trash button deletes it, restorable from Archived (AC1, AC2, AC5)", async ({ page }) => {
  await seedInventory({ items: [consumable("Synthetic flour", { unit: "lb" }), consumable("Synthetic sugar", { unit: "lb" })] });
  await addDeleteColumn(page);

  // AC5 + Cancel: the button doesn't open the record, and Cancel keeps the row.
  await page.getByRole("button", { name: "Delete Synthetic flour" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete Synthetic flour?" });
  await expect(confirm).toContainText("You can restore it from Settings › Archived.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/#\/kitchen\/ingredients$/);
  await expect(page.getByRole("row", { name: /Synthetic flour/ })).toBeVisible();

  // AC2: Delete removes it from the table and lists it in Settings › Archived.
  await page.getByRole("button", { name: "Delete Synthetic flour" }).click();
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("row", { name: /Synthetic flour/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Synthetic sugar/ })).toBeVisible();
  await expect(page).toHaveURL(/#\/kitchen\/ingredients$/);

  await page.goto("/#/settings/archived");
  const archived = page.getByRole("row", { name: /Synthetic flour/ });
  await expect(archived).toBeVisible();
  await archived.getByRole("button", { name: "Restore Synthetic flour" }).click();
  await expect(archived).toHaveCount(0);
  await page.goto("/#/kitchen/ingredients");
  await page.reload();
  await expect(page.getByText("Synthetic flour", { exact: true }).first()).toBeVisible();
});

test("a role that can't delete ingredients sees no Delete column (AC3)", async ({ page, browser }) => {
  await seedInventory({ items: [consumable("Synthetic flour", { unit: "lb" })] });
  await addDeleteColumn(page);

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: kitchenStaff.id });
  await other.goto("/#/kitchen/ingredients");
  await expect(other.getByText("Synthetic flour").first()).toBeVisible();
  await expect(other.getByRole("columnheader", { name: "Delete", exact: true })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "Delete Synthetic flour" })).toHaveCount(0);
  await context.close();
});

test("a delete the server refuses shows the reason and the row stays (AC4)", async ({ page }) => {
  const flour = consumable("Synthetic flour", { unit: "lb" });
  await seedInventory({ items: [flour] });
  await addDeleteColumn(page);
  // The server's refusal for a record with linked data, as the deletions
  // endpoint returns it.
  await page.route("**/api/deletions/inventory_item", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ deleted: [], skipped: [{ id: flour.id, name: "Synthetic flour", reason: "is reserved for events" }] }),
    }),
  );
  await page.getByRole("button", { name: "Delete Synthetic flour" }).click();
  await page.getByRole("dialog", { name: "Delete Synthetic flour?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "is reserved for events" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Synthetic flour/ })).toBeVisible();
});

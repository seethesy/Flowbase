import { test, expect } from "../auth-fixture";
import { choose } from "../dropdown";
import { browserDb, seedInventory } from "../database";
import { consumable } from "../fixtures";
import { seedUsers } from "../../../worker/db/seed";
import { createRecipe } from "../../../worker/records/kitchen/recipes";
import { recipeInputSchema } from "../../../shared/recipes";

// FLOW-426: a dish's subcategory, the other menu categories it is listed under
// and its allergen note are fields of their own, shown on the list, the recipe
// page and the kitchen card.
test("shows a dish's subcategory, every menu category and its allergen note", async ({ page }) => {
  const rib = consumable("Synthetic short rib");
  await seedInventory({ items: [rib] });
  const admin = seedUsers[0];
  const dish = await browserDb((db) => createRecipe(db, { userId: admin.id, role: admin.role }, recipeInputSchema.parse({
    name: "Synthetic braised rib", category: "Mains", subcategory: "Braised",
    otherCategories: [{ category: "Sides", subcategory: "" }],
    lines: [{ itemId: rib.id, quantity: 6, unit: "lb", prepNote: "" }],
    allergens: ["Milk"], allergenNote: "Milk (in the jus)",
  })));
  await page.goto("/#/recipes");
  const row = page.getByRole("row", { name: /Synthetic braised rib/ });
  await expect(row).toContainText("Braised");
  // Listed under Sides as well as Mains.
  await choose(page.getByRole("combobox", { name: "Category" }).first(), { label: "Sides" });
  await expect(row).toBeVisible();
  await choose(page.getByRole("combobox", { name: "Subcategory" }), { label: "Braised" });
  await expect(row).toBeVisible();

  await page.goto(`/#/recipes/${dish.id}`);
  await expect(page.getByText("Also listed under Sides")).toBeVisible();
  await expect(page.getByText("Milk (in the jus)")).toBeVisible();
  await expect(page.getByText(/^Subcategory:/)).toHaveCount(0);
});

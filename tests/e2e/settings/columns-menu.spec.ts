import { test, expect, type Page } from "../auth-fixture";
import { consumable } from "../fixtures";
import { seedInventory } from "../database";

// FLOW-423 against the real Worker: a table's Columns menu is drawn above the
// page, so its card never clips it, it stays on screen, and no two options
// share a name.
const edit = (page: Page) => page.getByRole("button", { name: "Edit screen text" }).click();
const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
};

test("Kitchen › Ingredients' Columns menu opens fully visible, scrolls, and names every option once (AC1–AC4)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await seedInventory({ items: [consumable("Synthetic flour", { unit: "lb" })] });
  await page.goto("/#/kitchen/ingredients");
  await expect(page.getByText("Synthetic flour").first()).toBeVisible();
  await edit(page);
  const card = page.locator(".table-card").first();
  const before = (await card.boundingBox())!.height;
  await page.getByRole("button", { name: "Columns" }).click();
  const picker = page.getByRole("dialog", { name: "Columns" });
  await expect(picker).toBeVisible();

  // AC1/AC2: inside the viewport, the card's height unchanged.
  const box = (await picker.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(520);
  expect((await card.boundingBox())!.height).toBe(before);

  // Every option reachable by scrolling the menu; the menu stays open.
  const options = picker.getByRole("checkbox");
  const last = options.last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(picker.getByRole("button", { name: "Done" })).toBeVisible();

  // AC3: no two options share a visible name.
  const names = await picker.locator(".layout-column-picker label").allInnerTexts();
  const trimmed = names.map((name) => name.replace(/\s*\(locked\)$/, "").trim().toLowerCase());
  expect(new Set(trimmed).size).toBe(trimmed.length);
  expect(trimmed).toContain("legacy category");

  await picker.getByRole("button", { name: "Done" }).click();
  await expect(picker).toHaveCount(0);

  // Escape and a click outside close it.
  await page.getByRole("button", { name: "Columns" }).click();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("heading", { level: 1 }).first().click();
  await expect(picker).toHaveCount(0);

  // AC4: choosing, reordering and saving still apply.
  await page.getByRole("button", { name: "Columns" }).click();
  await picker.getByRole("checkbox", { name: "Show Unit", exact: true }).click();
  await picker.getByRole("button", { name: "Move Unit left" }).click();
  await picker.getByRole("button", { name: "Done" }).click();
  await save(page);
  await expect(page.getByRole("columnheader", { name: "Unit", exact: true })).toBeVisible();
});

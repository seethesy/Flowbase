import { test, expect, type Page } from "../auth-fixture";

// FLOW-442: the links in Settings' Staff access and Deleted records cards are
// underlined (and stay so on hover and focus); the "·" separators aren't.

const card = (page: Page, title: string) =>
  page.locator("section.panel", { has: page.getByRole("heading", { name: title, exact: true }) });
const decoration = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((element) => getComputedStyle(element).textDecorationLine);

test("Staff access and Deleted records links are underlined, on hover and focus too", async ({ page }) => {
  await page.goto("/#/settings");
  for (const [view, title] of [["Staff", "Staff access"], ["History", "Deleted records"]] as const) {
    await page.getByRole("tab", { name: view, exact: true }).click();
    const links = card(page, title).getByRole("link");
    await expect(links.first()).toBeVisible();
    const count = await links.count();
    expect(count).toBeGreaterThanOrEqual(1);
    for (let index = 0; index < count; index += 1) {
      const link = links.nth(index);
      expect(await decoration(link)).toContain("underline");
      await link.hover();
      expect(await decoration(link)).toContain("underline");
      await link.focus();
      expect(await decoration(link)).toContain("underline");
    }
  }
  // AC2: the separator text between the Staff access links isn't underlined.
  await page.getByRole("tab", { name: "Staff" }).click();
  const paragraph = card(page, "Staff access").locator("p.settings-links");
  expect(await decoration(paragraph)).toBe("none");
});

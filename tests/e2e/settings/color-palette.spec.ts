import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { choose } from "../dropdown";

// FLOW-456: the live-edit color palette (Flowbase colors, then the Admin's
// saved colors) and the app's red #a91e34, against the real Worker and database.

const openHeadingStyle = async (page: Page) => {
  await page.goto("/#/venues");
  await page.getByRole("button", { name: "Edit screen text" }).click();
  const toolbar = page.getByRole("toolbar", { name: "Page layout" });
  await choose(toolbar.getByRole("combobox", { name: "Add text" }), "heading");
  await page.getByRole("textbox", { name: "Heading text" }).fill("Palette check");
  await page.getByRole("button", { name: "Style Heading" }).click();
  return page.getByRole("dialog", { name: "Style" });
};

test("an Admin's saved color shows in every Style control after reload, and removes (AC2, AC3)", async ({ page, browser }) => {
  const style = await openHeadingStyle(page);
  const flowbase = style.getByRole("group", { name: "Background color: Flowbase colors" });
  await expect(flowbase.getByRole("button").first()).toHaveAttribute("aria-label", "Background color: White #ffffff");
  await expect(flowbase.getByRole("button").nth(1)).toHaveAttribute("aria-label", "Background color: Flowbase green #327459");
  await expect(flowbase.getByRole("button", { name: "Background color: Red #a91e34" })).toBeVisible();

  const yours = style.getByRole("group", { name: "Background color: Your colors" });
  await yours.getByRole("button", { name: "+ Add color (hex)" }).click();
  await yours.getByRole("textbox", { name: "Background color: new color hex" }).fill("#0f766e");
  await yours.getByRole("button", { name: "Add", exact: true }).click();
  await expect(style.getByRole("group", { name: "Text color: Your colors" }).getByRole("button", { name: "Text color: Your color #0f766e" })).toBeVisible();
  await style.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();

  // Another Admin session sees it after reload.
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other);
  await other.goto("/#/venues");
  await other.getByRole("button", { name: "Edit screen text" }).click();
  await other.getByRole("button", { name: "Style Heading" }).click();
  const otherStyle = other.getByRole("dialog", { name: "Style" });
  const otherYours = otherStyle.getByRole("group", { name: "Accent stripe: Your colors" });
  await expect(otherYours.getByRole("button", { name: "Accent stripe: Your color #0f766e" })).toBeVisible();

  // Removing works.
  await otherYours.getByRole("button", { name: "Remove #0f766e from Your colors" }).click();
  await expect(otherYours.getByRole("button", { name: /#0f766e/ })).toHaveCount(0);
  await otherStyle.getByRole("button", { name: "Done" }).click();
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await expect(other.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  await context.close();

  await page.reload();
  await page.getByRole("button", { name: "Edit screen text" }).click();
  await page.getByRole("button", { name: "Style Heading" }).click();
  await expect(page.getByRole("dialog", { name: "Style" }).getByRole("button", { name: /Your color #0f766e/ })).toHaveCount(0);
});

test("a low-contrast pair is still refused, its reason in the app's red (AC1, AC4)", async ({ page }) => {
  const style = await openHeadingStyle(page);
  await style.getByRole("textbox", { name: "Text color hex" }).fill("#e8e7e7");
  const reason = style.getByRole("alert");
  await expect(reason).toContainText("hard to read");
  await expect(reason).toHaveCSS("color", "rgb(169, 30, 52)");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await style.getByRole("button", { name: "Text color: Flowbase green #327459" }).click();
  await expect(reason).toHaveCount(0);
});

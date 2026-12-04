import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { addTile, blockTab, saveAndExit, saveChanges, startEditing, styleSection } from "../live-edit";

// FLOW-456: the live-edit color palette (Flowbase colors, then the Admin's
// saved colors) and the app's red #a91e34, against the real Worker and database.

const openHeadingStyle = async (page: Page) => {
  await page.goto("/#/venues");
  await startEditing(page);
  await addTile(page, "Heading");
  // FLOW-525: a canvas text opens for typing on a double click.
  await page.getByRole("textbox", { name: "Heading text" }).dblclick();
  await page.getByRole("textbox", { name: "Heading text" }).fill("Palette check");
  return blockTab(page, "Heading", "Style");
};

test("an Admin's saved color shows in every Style control after reload, and removes (AC2, AC3)", async ({ page, browser }) => {
  const style = await openHeadingStyle(page);
  await style.getByRole("button", { name: "Pick background color", exact: true }).click();
  const flowbase = style.getByRole("group", { name: "Background color: Flowbase colors" });
  await expect(flowbase.getByRole("button").first()).toHaveAttribute("aria-label", "Background color: White #ffffff");
  await expect(flowbase.getByRole("button").nth(1)).toHaveAttribute("aria-label", "Background color: Flowbase green #327459");
  await expect(flowbase.getByRole("button", { name: "Background color: Red #a91e34" })).toBeVisible();

  const yours = style.getByRole("group", { name: "Background color: Your colors" });
  await yours.getByRole("button", { name: "+ Add color (hex)" }).click();
  await yours.getByRole("textbox", { name: "Background color: new color hex" }).fill("#0f766e");
  await yours.getByRole("button", { name: "Add", exact: true }).click();
  await styleSection(style, "Text");
  await style.getByRole("button", { name: "Pick text color", exact: true }).click();
  await expect(style.getByRole("group", { name: "Text color: Your colors" }).getByRole("button", { name: "Text color: Your color #0f766e" })).toBeVisible();
  await saveAndExit(page);

  // Another Admin session sees it after reload.
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other);
  await other.goto("/#/venues");
  await startEditing(other);
  const otherStyle = await blockTab(other, "Heading", "Style");
  await otherStyle.getByRole("button", { name: "Pick accent stripe", exact: true }).click();
  const otherYours = otherStyle.getByRole("group", { name: "Accent stripe: Your colors" });
  await expect(otherYours.getByRole("button", { name: "Accent stripe: Your color #0f766e" })).toBeVisible();

  // Removing works.
  await otherYours.getByRole("button", { name: "Remove #0f766e from Your colors" }).click();
  await expect(otherYours.getByRole("button", { name: /#0f766e/ })).toHaveCount(0);
  await saveAndExit(other);
  await context.close();

  await page.reload();
  await startEditing(page);
  const reloaded = await blockTab(page, "Heading", "Style");
  await styleSection(reloaded, "Text");
  await reloaded.getByRole("button", { name: "Pick text color", exact: true }).click();
  await expect(reloaded.getByRole("button", { name: /Your color #0f766e/ })).toHaveCount(0);
});

test("a low-contrast pair is still refused, its reason in the app's red (AC1, AC4)", async ({ page }) => {
  const style = await openHeadingStyle(page);
  await styleSection(style, "Text");
  await style.getByRole("button", { name: "Pick text color", exact: true }).click();
  await style.getByRole("textbox", { name: "Text color hex" }).fill("#e8e7e7");
  const reason = style.getByRole("alert");
  await expect(reason).toContainText("hard to read");
  await expect(reason).toHaveCSS("color", "rgb(169, 30, 52)");
  await expect(saveChanges(page)).toBeDisabled();
  await style.getByRole("button", { name: "Text color: Flowbase green #327459" }).click();
  await expect(reason).toHaveCount(0);
});

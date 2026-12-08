import { startEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";
import { test, expect } from "../auth-fixture";

// FLOW-515 as the seeded Admin: the base default proposal is listed, a block
// moves with the keyboard, Publish makes the draft the next live version, and
// the sample preview renders the draft.

test("reorders a block and publishes the draft as version 2 (AC2, AC4)", async ({ page }) => {
  await page.goto("/#/settings?view=templates");
  const list = page.locator("section.template-list");
  await expect(list.getByRole("button", { name: /Base default proposal/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /Base default BEO/ })).toBeVisible();
  await list.getByRole("button", { name: /Base default proposal/ }).click();
  await expect(page.getByText("Live version 1")).toBeVisible();

  const header = page.getByRole("listitem", { name: /^Header, Locked text, block 1 of/ });
  await header.focus();
  await page.keyboard.press("Alt+ArrowDown");
  // Focus stays on the moved block.
  await expect(page.getByRole("listitem", { name: /^Header, Locked text, block 2 of/ })).toBeFocused();

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Live version 2")).toBeVisible();
  await expect(page.getByText("Version 1", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Preview with a sample event" }).click();
  await expect(page.getByRole("button", { name: "Back to the builder" })).toBeVisible();
  await expect(page.locator("svg.document-preview-page").first()).toBeVisible();
});

test("previews the default invoice with its number and deposit", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/settings?view=templates");
  await page.getByRole("button", { name: /Base default invoice/ }).click();
  await page.getByRole("button", { name: "Preview with a sample event" }).click();
  const preview = page.locator("svg.document-preview-page").first();
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("INV-1205");
  // FLOW-704: the statement's totals.
  await expect(preview).toContainText("Balance due");
  await page.getByRole("button", { name: "Back to the builder" }).click();
  // Editor open (FLOW-525: a click selects, so the page acts before it opens).
  // The builder's card remounts in edit mode; the picked template stays.
  await startEditing(page);
  await expect(page.getByRole("textbox", { name: "Template name" })).toHaveValue(/Base default invoice/);
  const actions = page.locator(".template-builder-actions");
  await expect(actions.getByRole("button", { name: "Preview with a sample event" })).toBeVisible();
  await expectNoCrowding(page.locator(".template-builder-head"));
});

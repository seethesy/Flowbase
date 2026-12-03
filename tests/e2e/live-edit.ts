import { expect, type Locator, type Page } from "@playwright/test";

// The Workspace Builder's editor shell (FLOW-455) for every spec: the Edit page
// button, the top bar's Save changes ▾ and Cancel, and selecting an element on
// the page so its mini toolbar shows.

export const editPage = (page: Page) => page.getByRole("button", { name: "Edit page" });
export const editorBar = (page: Page) => page.getByRole("toolbar", { name: "Page editor" });
export const saveChanges = (page: Page) => editorBar(page).getByRole("button", { name: "Save changes" });
export async function startEditing(page: Page) {
  await editPage(page).click();
  await expect(editorBar(page)).toBeVisible();
}
// Save changes ▾ › Save and exit; back to the Edit page button.
export async function saveAndExit(page: Page) {
  await saveChanges(page).click();
  await page.getByRole("menuitem", { name: "Save and exit" }).click();
  await expect(editPage(page)).toBeVisible();
}
export async function saveAndKeepEditing(page: Page) {
  await saveChanges(page).click();
  await page.getByRole("menuitem", { name: "Save and keep editing" }).click();
  await expect(saveChanges(page)).toBeDisabled();
}
export async function cancelEditing(page: Page) {
  await editorBar(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editPage(page)).toBeVisible();
}
// Selects an element (a page block or a card's box) by clicking its frame's
// edge, so its mini toolbar shows; returns the toolbar.
export async function select(page: Page, frame: Locator, name: string) {
  await frame.click({ position: { x: 3, y: 3 } });
  const tools = page.getByRole("toolbar", { name: `${name} tools` });
  await expect(tools).toBeVisible();
  return tools;
}
// An element's mini-toolbar button (FLOW-455): selects the page block or card
// box named `element` (its frame's label starts "<element>, row"), then
// returns the button, e.g. tool(page, "List", "Style List").
export async function tool(page: Page, element: string, button: string) {
  const name = new RegExp(`^${element.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, row \\d`);
  const frame = page.locator("[data-grid-key][data-slot-key]").and(page.getByLabel(name)).first();
  const tools = await select(page, frame, element);
  return tools.getByRole("button", { name: button, exact: true });
}

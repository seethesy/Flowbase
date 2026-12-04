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
// Live edit folds the sidebar to its icons (FLOW-486); its edge opens it for
// this edit session, to click a heading's words. A phone's drawer is separate.
export async function unfoldSidebar(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) < 768) return;
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  if (await page.locator(".sidebar.collapsed").isVisible() && (await expand.isVisible())) await expand.click();
  await expect(page.locator(".app-shell")).not.toHaveClass(/shell-collapsed/);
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
  // Focusing the frame selects it as a press on its edge does, wherever the
  // editor's zoom draws that edge (FLOW-490).
  await frame.evaluate((element) => (element as HTMLElement).blur());
  await frame.focus();
  const tools = page.getByRole("toolbar", { name: `${name} tools` });
  await expect(tools).toBeVisible();
  return tools;
}
// An element's mini-toolbar button (FLOW-455): selects the page block or card
// box named `element` (its frame's label starts "<element>, row"), then
// returns the button, e.g. tool(page, "List", "Lock List").
export async function tool(page: Page, element: string, button: string) {
  const name = new RegExp(`^${element.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, row \\d`);
  const frame = page.locator("[data-grid-key][data-slot-key]").and(page.getByLabel(name)).first();
  const tools = await select(page, frame, element);
  return tools.getByRole("button", { name: button, exact: true });
}

// ---- The inspector (FLOW-459/460/480) ------------------------------------------

export const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
// One of the selected element's tabs: Content, Layout, Style or Visibility.
export async function inspectorTab(page: Page, name: "Content" | "Layout" | "Style" | "Visibility") {
  await inspector(page).getByRole("tab", { name, exact: true }).click();
  return inspector(page).getByRole("tabpanel");
}
// Selects a heading, words, a button, a filter bar or a table by its name
// (FLOW-480), from the keyboard so no click reaches what's inside it.
export async function selectElement(page: Page, name: string | RegExp) {
  const element = page.locator("[data-selectable]").and(page.getByRole("group", { name, exact: typeof name === "string" })).first();
  await element.focus();
  await element.press("Enter");
  await expect(element).toHaveAttribute("data-selected", "true");
  return element;
}
// A table's Content tab (Columns, Filters, Rows): the first table on the page,
// or the one named ("Events table").
export async function tableSettings(page: Page, name?: string) {
  const table = name
    ? page.locator("[data-layout-table]").and(page.getByRole("group", { name, exact: true })).first()
    : page.locator("[data-layout-table]").first();
  await table.focus();
  await table.press("Enter");
  await expect(table).toHaveAttribute("data-selected", "true");
  return inspectorTab(page, "Content");
}
// A page block's or card box's tab, after selecting it with tool()'s frame.
export async function blockTab(page: Page, element: string, name: "Content" | "Layout" | "Style" | "Visibility") {
  await tool(page, element, `Edit ${element}`);
  return inspectorTab(page, name);
}
// Opens one part of the Style tab's accordion (FLOW-547): "Card", "Title",
// "Text", "Buttons", "Table" (a box's is "Box", a button's "Button" and
// "Around the button"). The other parts close.
export async function styleSection(style: Locator, name: string) {
  const head = style.locator("button.layout-style-section-head").filter({ has: style.page().locator(".layout-style-section-title", { hasText: new RegExp(`^${name}$`) }) });
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
  return style.getByRole("group", { name, exact: true });
}
// ---- The rail's panels (FLOW-465, FLOW-466) ------------------------------------

export type PanelName = "Add" | "Structure" | "Grid" | "Menu" | "Words" | "Deleted";
// Opens a panel from the tool rail (once) and returns it.
export async function openPanel(page: Page, name: PanelName) {
  const button = page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name, exact: true });
  const panel = page.getByRole("complementary", { name: `${name} panel` });
  // Open, or brought forward from behind the dock's Inspector tab (FLOW-486).
  if ((await button.getAttribute("aria-pressed")) !== "true" || !(await panel.isVisible())) await button.click();
  await expect(panel).toBeVisible();
  return panel;
}
// The Add panel's tile (FLOW-465, FLOW-529, FLOW-547): "Rows", "Rows · Oreo",
// "Fields", "Table", "Text", "Heading", "Button", "List", "Note" or "Divider".
// It goes where the panel's "Adding to:" says (the page, unless an organizer
// or a nested grid is selected).
export async function addTile(page: Page, tile: string) {
  let panel = await openPanel(page, "Add");
  // FLOW-529: with a Fields card's box selected, organizers are refused there;
  // Esc (which may also close the panel) sends them to the page.
  if ((await panel.getByRole("button", { name: tile, exact: true }).getAttribute("aria-disabled")) === "true") {
    await page.keyboard.press("Escape");
    panel = await openPanel(page, "Add");
  }
  const button = panel.getByRole("button", { name: tile, exact: true });
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await button.click();
  // With an empty cell it asks where (then: a new row at the bottom); else it goes in at once.
  const bottom = page.getByRole("button", { name: "New row at bottom", exact: true });
  const said = page.locator(".layout-grid-message").filter({ hasText: /goes into|Pick an empty cell/ });
  await expect(bottom.or(said).first()).toBeVisible();
  if (await bottom.isVisible()) await bottom.click();
}
// Add a card (FLOW-459, FLOW-465): it goes on the page, selected, with its
// Content tab open; returns that tab's "Card content" group.
export async function addCard(page: Page) {
  await addTile(page, "Rows");
  const content = inspector(page).getByRole("group", { name: "Card content" });
  await expect(content).toBeVisible();
  return content;
}
// A card's heading in its Content tab: new cards have none (FLOW-464), so
// + Add heading first.
export async function setCardHeading(content: Locator, text: string) {
  const add = content.getByRole("button", { name: "+ Add heading" });
  const field = content.getByLabel("Heading", { exact: true });
  await expect(add.or(field).first()).toBeVisible();
  if (await add.isVisible()) await add.click();
  await field.fill(text);
}
// A sidebar heading of the Admin's own, from the Menu panel (FLOW-466).
export async function addMenuHeading(page: Page, name: string) {
  const menu = await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Add heading" }).click();
  await menu.getByRole("textbox", { name: "New heading" }).fill(name);
  await menu.getByRole("textbox", { name: "New heading" }).press("Enter");
}
// The Deleted panel's lists (FLOW-466).
export async function deletedPanel(page: Page) {
  return openPanel(page, "Deleted");
}
// Reset this page to the original, confirmed.
export async function resetPage(page: Page, label = "Reset this page to the original…") {
  const panel = await deletedPanel(page);
  await panel.getByRole("button", { name: label, exact: true }).click();
  await panel.getByRole("alertdialog", { name: "Reset page layout?" }).getByRole("button", { name: "Reset", exact: true }).click();
}
// A card's Content tab, from its mini toolbar's Edit.
export async function cardContent(page: Page, name: string) {
  await (await tool(page, name, `Edit ${name}`)).click();
  const content = inspector(page).getByRole("group", { name: "Card content" });
  await expect(content).toBeVisible();
  return content;
}
// A page block's "Show on phones" in its Layout tab (FLOW-459; was the mini
// toolbar's "Hide on phone"): pressing it toggles the block on phones.
export async function phoneToggle(page: Page, element: string) {
  const layout = await blockTab(page, element, "Layout");
  return layout.getByRole("checkbox", { name: "Show on phones" });
}

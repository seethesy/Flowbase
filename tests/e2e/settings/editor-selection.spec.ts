import { test, expect, type Page } from "../auth-fixture";
import type { Locator } from "@playwright/test";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { expectNoCrowding } from "../no-crowding";
import { builtin, editBlock, editGrid, putLayout, row, rowsDoc } from "./page-grid-helpers";
import { inspector, startEditing } from "../live-edit";

// On the real Worker and database, at 1280×800 with the editor open:
// FLOW-578: the first click selects the organizer, a second the element inside
// it; a click on empty space or Esc clears the selection; Enter, Tab and Esc
// step in and out from the keyboard.
// FLOW-579: the mini toolbar sits inside the element's top-left corner, the
// row bar sits flush on the row's top edge and shares its hover area, and
// the bar's text is 13 px (size labels 11 px).

const KEY = "events.detail";
// Event details (a Fields organizer) on row 1, Notes on row 2.
const doc = rowsDoc([row([10000], 3000), row([10000], 2000)], [builtin("event-details", 0, 0), builtin("event-notes", 0, 1)]);
const details = (page: Page) => editBlock(page, KEY, "event-details");
const fields = (page: Page) => details(page).locator(".layout-card-box-frame");
const selectedName = (page: Page) => inspector(page).locator(".editor-inspector-title");
const isSelected = (locator: Locator) => expect(locator).toHaveAttribute("data-selected", "true");
const notSelected = (locator: Locator) => expect(locator).not.toHaveAttribute("data-selected", "true");
const rowBar = (page: Page, y: number) => editGrid(page, KEY).getByRole("toolbar", { name: `Row ${y} actions` });
// Clicks a field near its lower right, clear of a mini toolbar in an organizer's top-left corner.
async function clickField(page: Page, index: number) {
  const box = (await fields(page).nth(index).boundingBox())!;
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 8);
}

async function seed(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const result = await putLayout(page, KEY, doc);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  await page.reload();
  await startEditing(page);
  await expect(fields(page).nth(1)).toBeVisible();
}

test("FLOW-578 AC1, AC2: one click on a field selects its organizer, a second the field; then another field in one click", async ({ page }) => {
  await seed(page);
  await clickField(page, 1);
  await isSelected(details(page));
  await notSelected(fields(page).nth(1));
  await clickField(page, 1);
  await isSelected(fields(page).nth(1));
  await notSelected(details(page));
  await clickField(page, 2);
  await isSelected(fields(page).nth(2));
  await notSelected(fields(page).nth(1));
  // The selected field's mini toolbar fits inside it without crowding.
  const tools = fields(page).nth(2).getByRole("toolbar", { name: /tools$/ });
  await expect(tools).toBeVisible();
  await expectNoCrowding(tools);
});

test("FLOW-578 AC3: a click on empty space between rows, or Esc, clears the selection and closes the mini toolbar and row actions", async ({ page }) => {
  await seed(page);
  await clickField(page, 1);
  await isSelected(details(page));
  await expect(page.getByRole("toolbar", { name: /tools$/ })).toHaveCount(1);
  // Between row 1 and row 2, in the middle.
  const [first, second] = [(await details(page).boundingBox())!, (await editBlock(page, KEY, "event-notes").boundingBox())!];
  await page.mouse.click(first.x + first.width / 2, (first.y + first.height + second.y) / 2);
  await expect(page.locator(".page-zoom [data-selected='true']")).toHaveCount(0);
  await expect(page.getByRole("toolbar", { name: /tools$/ })).toHaveCount(0);
  await expect(editGrid(page, KEY).locator(".layout-line-guides.is-active")).toHaveCount(0);
  await expect(selectedName(page)).toHaveText("Nothing selected");
  // Esc does the same.
  await clickField(page, 1);
  await isSelected(details(page));
  await page.mouse.move(5, 790);
  await page.keyboard.press("Escape");
  await expect(page.locator(".page-zoom [data-selected='true']")).toHaveCount(0);
  await expect(page.getByRole("toolbar", { name: /tools$/ })).toHaveCount(0);
  await expect(rowBar(page, 1)).toBeHidden();
});

test("FLOW-578 AC4: double-clicking a heading inside an unselected organizer still opens word editing", async ({ page }) => {
  await seed(page);
  await notSelected(details(page));
  await details(page).getByText("Event details", { exact: true }).first().dblclick();
  await expect(page.getByRole("dialog", { name: "Edit text" })).toBeVisible();
});

test("FLOW-578 AC5: Enter steps into the selected organizer, Tab moves to the next element, Esc steps out, a second Esc clears", async ({ page }) => {
  await seed(page);
  await details(page).focus();
  await isSelected(details(page));
  await page.keyboard.press("Enter");
  await isSelected(fields(page).nth(0));
  await page.keyboard.press("Tab");
  await isSelected(fields(page).nth(1));
  await notSelected(fields(page).nth(0));
  await page.keyboard.press("Shift+Tab");
  await isSelected(fields(page).nth(0));
  await page.keyboard.press("Escape");
  await isSelected(details(page));
  await page.keyboard.press("Escape");
  await expect(page.locator(".page-zoom [data-selected='true']")).toHaveCount(0);
});

test("FLOW-579 AC1: with an element selected in the top row, the row's quick actions are fully visible and clickable", async ({ page }) => {
  await seed(page);
  await clickField(page, 1);
  await clickField(page, 1);
  await isSelected(fields(page).nth(1));
  // Selecting the organizer too: its toolbar is inside its top-left corner.
  await page.keyboard.press("Escape");
  await isSelected(details(page));
  const tools = details(page).getByRole("toolbar", { name: /tools$/ });
  const bar = rowBar(page, 1);
  await expect(bar).toBeVisible();
  const [t, b, d] = [(await tools.boundingBox())!, (await bar.boundingBox())!, (await details(page).boundingBox())!];
  // The toolbar is inside the organizer; the bar is above it, clear of the toolbar.
  expect(t.y).toBeGreaterThanOrEqual(d.y - 1);
  expect(t.x).toBeGreaterThanOrEqual(d.x - 1);
  expect(b.y + b.height).toBeLessThanOrEqual(t.y + 1);
  // Every quick action takes the click at its centre.
  for (const button of await bar.getByRole("button").all()) await button.click({ trial: true });
  await bar.getByRole("button", { name: "+ Row below" }).click();
  await expect(editGrid(page, KEY).locator("[data-empty-cell]")).not.toHaveCount(0);
  await expectNoCrowding(bar);
  await expectNoCrowding(tools);
});

test("FLOW-579 AC2: moving the pointer from the middle of a row straight up to its bar keeps the bar open, and its buttons work", async ({ page }) => {
  await seed(page);
  const notes = editBlock(page, KEY, "event-notes");
  const area = (await notes.boundingBox())!;
  // Nothing selected: only the pointer opens the bar.
  await page.mouse.move(area.x + area.width - 40, area.y + area.height / 2);
  const bar = rowBar(page, 2);
  await expect(bar).toBeVisible();
  const target = (await bar.getByRole("button", { name: "Equal columns" }).boundingBox())!;
  const x = target.x + target.width / 2;
  await page.mouse.move(x, area.y + area.height / 2);
  const from = area.y + area.height / 2;
  const to = target.y + target.height / 2;
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(x, from + ((to - from) * step) / 12);
    await expect(bar).toBeVisible();
  }
  // Flush: no gap between the bar and the row.
  const shown = (await bar.boundingBox())!;
  const rowTop = await editGrid(page, KEY).locator(".grid-row[data-row='1']").evaluate((element) => element.getBoundingClientRect().top);
  expect(Math.abs(shown.y + shown.height - rowTop)).toBeLessThanOrEqual(1);
  await page.mouse.down();
  await page.mouse.up();
  await bar.getByRole("button", { name: "+ Row above" }).click();
  await expect(editGrid(page, KEY).locator("[data-empty-cell]")).not.toHaveCount(0);
});

test("FLOW-579 AC3: the row bar's text is 13 px and its size labels 11 px", async ({ page }) => {
  await seed(page);
  await clickField(page, 1);
  const bar = rowBar(page, 1);
  await expect(bar).toBeVisible();
  const size = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).fontSize);
  expect(await size(bar.getByRole("button").first())).toBe("13px");
  expect(await size(editGrid(page, KEY).locator(".layout-row-label button").first())).toBe("11px");
  await editGrid(page, KEY).locator(".grid-row[data-row='0']").hover({ position: { x: 40, y: 40 } });
  const colLabel = editGrid(page, KEY).locator(".layout-col-label button").first();
  if (await colLabel.count()) expect(await size(colLabel)).toBe("11px");
});

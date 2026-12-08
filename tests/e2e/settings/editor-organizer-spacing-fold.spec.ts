import { expect, test, type Page } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { addTile, cancelEditing, inspector, inspectorTab, saveAndExit, startEditing } from "../live-edit";
import { boxOf, builtin, editBlock, GAP, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import type { LayoutBlock } from "../../../shared/layout";

// FLOW-533 (an organizer's own grid, in its Grid tab since FLOW-589; one "+ Add"), FLOW-534
// (spacing you can see; Settings cards stop padding out) and FLOW-535
// (column-based collapse; Notes collapsible) on the real Worker and database.
test.use({ openCards: false });

const open = { allowed: true, start: "open" as const, stamp: "s1" };

test("FLOW-533, FLOW-589 AC4: a Fields organizer's grid is set in its Grid tab and its Content tab has one + Add (AC1, AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto("/#/sales/network?view=venues");
  await startEditing(page);
  await addTile(page, "Fields");
  const content = inspector(page).getByRole("group", { name: "Card content" });
  await expect(content).toBeVisible();
  // AC3: one "+ Add", no mini grid editor, no "Add text…" menus.
  await expect(content.getByRole("button", { name: "+ Add", exact: true })).toHaveCount(1);
  await expect(content.getByRole("group", { name: "Box layout" })).toHaveCount(0);
  await expect(content.getByRole("combobox", { name: /Add text|Add field or text/ })).toHaveCount(0);
  // AC1: Columns 3 and Rows 2 in the Grid tab (FLOW-589 moved them from Layout).
  const grid = await inspectorTab(page, "Grid");
  const inside = grid.getByRole("region", { name: "Inside this organizer" });
  // Step each from where the new card starts to Columns 3 and Rows 2.
  for (const [name, target] of [["Columns", 3], ["Rows", 2]] as const) {
    const start = Number(await inside.getByRole("spinbutton", { name }).inputValue());
    for (let i = start; i !== target; i += start < target ? 1 : -1)
      await inside.getByRole("button", { name: `${start < target ? "Increase" : "Decrease"} ${name}` }).click();
  }
  await expect(inside.getByRole("spinbutton", { name: "Columns" })).toHaveValue("3");
  await expect(inside.getByRole("spinbutton", { name: "Rows" })).toHaveValue("2");
  // The canvas draws the organizer's inner grid at the same time.
  const canvas = page.locator(".layout-organizer-canvas");
  await expect(canvas.locator(".layout-card-grid-frame > .grid-row")).toHaveCount(2);
  const tracks = await canvas.locator(".layout-card-grid-frame > .grid-row").first().evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(tracks).toBe(3);
  await saveAndExit(page);
  // It saved, and view mode draws it.
  const view = page.locator('.page-grid[data-page-layout="venues.list"] [data-card-id] .layout-boxes').first();
  await expect(view.locator(":scope > .grid-row")).toHaveCount(2);
});

test("FLOW-534: hovering a card's Spacing shows its margin, border and padding, updated on each press (AC1)", async ({ page }) => {
  await page.goto("/#/sales/network?view=venues");
  await startEditing(page);
  await addTile(page, "Table");
  const layout = await inspectorTab(page, "Layout");
  const spacing = layout.getByRole("group", { name: "Spacing" });
  // A new card starts at Fit (FLOW-763: no spacing of its own, so it lines up
  // with the page's cards): margin 0 and a card's own padding, 20.
  await expect(spacing.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
  await spacing.hover();
  const overlay = page.getByTestId("spacing-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay.getByText("margin 0")).toBeVisible();
  await expect(overlay.getByText("padding 20")).toBeVisible();
  await spacing.getByRole("button", { name: "Custom" }).click();
  await spacing.getByRole("button", { name: "Increase Padding px" }).click();
  await expect(overlay.getByText("padding 21")).toBeVisible();
  await spacing.getByRole("button", { name: "Increase Padding px" }).click();
  await expect(overlay.getByText("padding 22")).toBeVisible();
});

test("FLOW-534: on Settings › Inventory a short card is only as tall as its content; a stretched card says so in edit mode (AC3, AC4)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/settings?view=inventory");
  const KEY = "settings.inventory";
  const doc = rowsDoc([row([5000, 5000], 2000)], [builtin("pull-list-buffer", 0, 0), builtin("locations", 1, 0)]);
  expect((await putLayout(page, KEY, doc)).status).toBe(200);
  await page.reload({ waitUntil: "networkidle" });
  const short = viewBlock(page, KEY, "pull-list-buffer");
  const tall = viewBlock(page, KEY, "locations");
  await expect(short).toBeVisible();
  await expect(tall).toBeVisible();
  const [a, b] = [await boxOf(short), await boxOf(tall)];
  expect(a.height).toBeLessThan(b.height - 40);
  // Fill turned on for the short card: in edit mode its extra space is labelled.
  const filled = rowsDoc([row([5000, 5000], 2000)], [builtin("pull-list-buffer", 0, 0, 1, 1, { fill: true }), builtin("locations", 1, 0)]);
  expect((await putLayout(page, KEY, filled)).status).toBe(200);
  await page.reload({ waitUntil: "networkidle" });
  await startEditing(page);
  await expect(editBlock(page, KEY, "pull-list-buffer").getByText("Stretched to match row")).toBeVisible();
  await expect(editBlock(page, KEY, "locations").getByText("Stretched to match row")).toBeHidden();
});

// Row 1: Company over columns 1–2 and Defaults in column 3; row 2: Email
// settings over columns 1–2 and SMS settings in column 3.
const KEY = "settings.company";
const merged = () => row([3333, 3333, 3334], 3000, { merges: [{ x: 0, w: 2 }] });
const blocks: LayoutBlock[] = [
  builtin("company", 0, 0, 2, 1, { fold: open }),
  builtin("defaults", 2, 0, 1, 1, { fold: open }),
  builtin("email-settings", 0, 1, 2, 1, { fold: open }),
  builtin("sms-settings", 2, 1, 1, 1, { fold: open }),
];
async function seedCompany(page: Page, extra: LayoutBlock[] = [], rows = [merged(), merged()]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/settings");
  expect((await putLayout(page, KEY, rowsDoc(rows, [...blocks, ...extra]))).status).toBe(200);
  await page.reload({ waitUntil: "networkidle" });
  await expect(viewBlock(page, KEY, "email-settings")).toBeVisible();
}
const fold = (page: Page, title: string) => page.getByRole("button", { name: `Fold ${title}`, exact: true }).click();
const unfold = (page: Page, title: string) => page.getByRole("button", { name: `Unfold ${title}`, exact: true }).click();

test("FLOW-535: folding the card above both columns moves the card below up; folding only the other column moves nothing (AC1, AC2, AC4)", async ({ page }) => {
  await seedCompany(page);
  const email = viewBlock(page, KEY, "email-settings");
  const before = await boxOf(email);
  // Only Defaults (column 3) folded: Email settings stays.
  await fold(page, "Defaults");
  await expect(viewBlock(page, KEY, "defaults")).toHaveAttribute("data-folded", "true");
  expect(Math.abs((await boxOf(email)).y - before.y)).toBeLessThanOrEqual(1);
  await unfold(page, "Defaults");
  // Company (columns 1–2) folded: Email settings moves up under its header.
  await fold(page, "Company profile");
  await expect(email).toHaveAttribute("data-lifted", "true");
  const company = await boxOf(viewBlock(page, KEY, "company"));
  const lifted = await boxOf(email);
  expect(Math.abs(lifted.y - (company.y + company.height + GAP))).toBeLessThanOrEqual(2);
  // AC4: edit mode shows the saved layout; nothing moves.
  await startEditing(page);
  const editCompany = await boxOf(editBlock(page, KEY, "company"));
  const editEmail = await boxOf(editBlock(page, KEY, "email-settings"));
  expect(editEmail.y).toBeGreaterThan(editCompany.y + 100);
  await expect(page.locator("[data-lifted]")).toHaveCount(0);
  await cancelEditing(page);
  await page.reload({ waitUntil: "networkidle" });
  // AC2: unfolding puts it back.
  await unfold(page, "Company profile");
  await expect(email).not.toHaveAttribute("data-lifted", "true");
  expect(Math.abs((await boxOf(email)).y - before.y)).toBeLessThanOrEqual(1);
});

test("FLOW-535: a Notes organizer set collapsible shows a chevron, folds to its header and remembers it (AC3)", async ({ page }) => {
  const note = { kind: "text", id: "note-kitchen", variant: "note", text: "Prep starts at 3", noteTitle: "Kitchen notes", x: 0, y: 2, w: 1, h: 1, fold: open } as unknown as LayoutBlock;
  await seedCompany(page, [note], [merged(), merged(), row([10000], 2000)]);
  const block = viewBlock(page, KEY, "note-kitchen");
  await expect(block.getByRole("button", { name: "Fold Kitchen notes" })).toBeVisible();
  await block.getByRole("button", { name: "Fold Kitchen notes" }).click();
  await expect(block).toHaveAttribute("data-folded", "true");
  await page.reload({ waitUntil: "networkidle" });
  await expect(block.getByRole("button", { name: "Unfold Kitchen notes" })).toHaveAttribute("aria-expanded", "false");
});

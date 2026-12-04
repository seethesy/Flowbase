import { eq } from "drizzle-orm";
import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { browserDb, seedRecords } from "../database";
import { fallGala, juniper } from "../fixtures";
import { uiCopy, uiLayout } from "../../../worker/db/schema";
import type { LayoutDoc } from "../../../shared/layout";
import { builtin, editBlock, editGrid, namedBlock, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { blockTab, cancelEditing, editorBar, inspector, openPanel, resetPage, saveAndExit, selectElement, startEditing, tableSettings, tool } from "../live-edit";

// The Workspace Builder's rail panels on the real Worker and database:
// FLOW-465 (Add and Structure), FLOW-466 (Deleted, Words and Menu) and
// FLOW-464 (any heading or text can be deleted; new items start with no
// heading; the "Heading" placeholder is retired).

const KEY = "inventory.bar";
const PATH = "/#/inventory/bar";
const staff = seedUsers.find((user) => user.role === "staff")!;
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
const stored = async (pageKey: string) =>
  browserDb(async (db) => (await db.select().from(uiLayout).where(eq(uiLayout.pageKey, pageKey)))[0]?.layout as LayoutDoc | undefined);

// Filters and List side by side in row 1 (30% of the screen: 270 px), row 2 empty.
async function seedBar(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH);
  const doc = rowsDoc([row([5000, 5000], 3000), row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("list", 1, 0)]);
  expect((await putLayout(page, KEY, doc)).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, KEY, "list")).toBeVisible();
}
const emptyCell = (page: Page, where: string) => editGrid(page, KEY).locator(`[data-empty-cell]`).and(page.getByLabel(new RegExp(`Empty cell, ${where}$`)));
const blockFrames = (page: Page) => editGrid(page, KEY).locator("[data-block-id]");

// ---- FLOW-465: the Add panel ----------------------------------------------------------

test("FLOW-465 AC1: dragging Table into an empty cell makes a table card with no heading, ready in its inspector", async ({ page }) => {
  await seedBar(page);
  await startEditing(page);
  const add = await openPanel(page, "Add");
  await add.getByRole("tab", { name: "Organizers" }).click();
  // FLOW-529: organizers only; no tile reads "Card".
  await expect(add.getByRole("button", { name: "Text", exact: true })).toHaveCount(0);
  await expect(add.getByRole("button", { name: /^Card/ })).toHaveCount(0);
  await add.getByRole("button", { name: "Table", exact: true }).dragTo(emptyCell(page, "row 2, column 1"));
  const card = editGrid(page, KEY).locator("[data-block-id^=card-]");
  await expect(card).toHaveAttribute("aria-label", /row 2, column 1/);
  await expect(card.getByRole("heading")).toHaveCount(0);
  const content = inspector(page).getByRole("group", { name: "Card content" });
  await expect(content).toBeVisible();
  await expect(content.getByRole("button", { name: "+ Add heading" })).toBeVisible();
  await expect(content.getByRole("radio", { name: "Table" })).toBeChecked();
  await saveAndExit(page);
  const card1 = (await stored(KEY))!.blocks.find((block) => block.kind === "card");
  expect(card1).toMatchObject({ y: 1, x: 0, kind: "card", card: { title: "", display: { type: "table" } } });
});

test("FLOW-465 AC2: a tile dropped between two rows makes a new 180 px row", async ({ page }) => {
  await seedBar(page);
  await startEditing(page);
  const add = await openPanel(page, "Add");
  const grid = editGrid(page, KEY);
  const rows = grid.locator(":scope > .grid-row");
  const first = (await rows.nth(0).boundingBox())!;
  const second = (await rows.nth(1).boundingBox())!;
  const box = (await grid.boundingBox())!;
  await add.getByRole("button", { name: "Text", exact: true }).dragTo(grid, {
    targetPosition: { x: box.width / 2, y: (first.y + first.height + second.y) / 2 - box.y },
  });
  await expect(page.locator(".layout-grid-message").first()).toHaveText("Text goes into a new row between rows 1 and 2, 180 px tall.");
  await saveAndExit(page);
  const doc = (await stored(KEY))!;
  // FLOW-528: the seeded 30% rows are 270 px.
  expect(doc.grid.rows.map((line) => line.height)).toEqual([270, 180, 270]);
  expect(doc.blocks.find((block) => block.kind === "text")).toMatchObject({ y: 1, x: 0, variant: "text" });
});

test("FLOW-465 AC5 (Add): with the keyboard a tile is picked, then a cell; a full page says why a tile is off", async ({ page }) => {
  await seedBar(page);
  await startEditing(page);
  const add = await openPanel(page, "Add");
  await add.getByRole("searchbox", { name: "Search elements" }).fill("divider");
  const divider = add.getByRole("button", { name: "Divider", exact: true });
  await divider.focus();
  await page.keyboard.press("Enter");
  const cell = emptyCell(page, "row 2, column 2");
  await expect(cell).toHaveAttribute("aria-label", /^Place here: /);
  await cell.focus();
  await page.keyboard.press("Enter");
  const added = editGrid(page, KEY).locator("[data-block-id^=divider]");
  await expect(added).toHaveAttribute("aria-label", /^Divider, row 2, column 2/);
  await expect(added.getByRole("separator")).toBeVisible();
  await cancelEditing(page);
});

// ---- FLOW-465: the Structure panel ----------------------------------------------------

async function seedEvent(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const doc = rowsDoc([row([10000], 3000), row([10000], 3000)], [builtin("client", 0, 0), builtin("event-notes", 0, 1)]);
  expect((await putLayout(page, "events.detail", doc)).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, "events.detail", "client")).toBeVisible();
}
const tree = (page: Page) => page.getByRole("tree", { name: "Page structure" });
// A block's row on the event page, from its frame's label ("Notes, row 2, column 1: …").
const rowOf = async (page: Page, id: string) =>
  Number((await editBlock(page, "events.detail", id).getAttribute("aria-label"))!.match(/, row (\d+),/)![1]);

test("FLOW-465 AC3, AC4: clicking Client in the tree selects it; dragging Notes onto Client moves it above", async ({ page }) => {
  await seedEvent(page);
  await startEditing(page);
  await openPanel(page, "Structure");
  await tree(page).getByRole("button", { name: "Client", exact: true }).click();
  await expect(editBlock(page, "events.detail", "client")).toHaveAttribute("data-selected", "true");
  // Selected from the tree, the Structure panel stays in front; its inspector
  // is the dock's other tab (FLOW-486).
  await expect(page.getByRole("tablist", { name: "Dock tabs" }).getByRole("tab", { name: "Inspector" })).toBeVisible();
  await expect(tree(page).getByRole("treeitem", { name: /Client/ }).first()).toHaveAttribute("aria-selected", "true");

  // The whole tree in view: a drag can't scroll the panel on its way.
  await page.setViewportSize({ width: 1440, height: 2600 });
  const [notesRow, clientRow] = [await rowOf(page, "event-notes"), await rowOf(page, "client")];
  expect(notesRow).toBeGreaterThan(clientRow);
  await tree(page).getByRole("button", { name: "Notes", exact: true }).dragTo(tree(page).getByRole("button", { name: "Client", exact: true }));
  // A taken cell swaps: Notes goes to Client's place, Client to Notes'.
  await expect(editBlock(page, "events.detail", "event-notes")).toHaveAttribute("aria-label", new RegExp(`^Notes, row ${clientRow}, column 1`));
  await expect(editBlock(page, "events.detail", "client")).toHaveAttribute("aria-label", new RegExp(`^Client, row ${notesRow}, column 1`));
  await cancelEditing(page);
});

test("FLOW-465 AC5 (Structure): Enter selects and Alt+Up moves Notes above Client; the eye hides and the lock locks", async ({ page }) => {
  await seedEvent(page);
  await startEditing(page);
  await openPanel(page, "Structure");
  const notes = tree(page).getByRole("button", { name: "Notes", exact: true });
  await notes.focus();
  await page.keyboard.press("Enter");
  await expect(editBlock(page, "events.detail", "event-notes")).toHaveAttribute("data-selected", "true");
  // Each Alt+Up swaps it with the element before it, until it is above Client.
  for (let step = 0; step < 12 && (await rowOf(page, "event-notes")) > (await rowOf(page, "client")); step += 1) {
    const before = await rowOf(page, "event-notes");
    await notes.focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => rowOf(page, "event-notes")).toBeLessThan(before);
  }
  expect(await rowOf(page, "event-notes")).toBeLessThan(await rowOf(page, "client"));
  await tree(page).getByRole("button", { name: "Lock Client" }).click();
  await expect(editBlock(page, "events.detail", "client")).toHaveAttribute("data-locked", "true");
  await tree(page).getByRole("button", { name: "Hide Notes" }).click();
  // Hidden items aren't listed; the Deleted panel has them.
  await expect(tree(page).getByRole("button", { name: "Notes", exact: true })).toHaveCount(0);
  await expect((await openPanel(page, "Deleted")).getByRole("button", { name: "Show Notes" })).toBeVisible();
  await cancelEditing(page);
});

// ---- FLOW-466: the Deleted panel ----------------------------------------------------------

test("FLOW-466 AC1: a hidden card and a deleted one land in their sections; Show and Restore put them back", async ({ page }) => {
  await seedBar(page);
  await startEditing(page);
  await (await tool(page, "Filters", "Hide Filters")).click();
  await (await tool(page, "List", "Delete List")).click();
  await page.getByRole("dialog", { name: "Delete List?" }).getByRole("button", { name: "Confirm" }).click();
  const panel = await openPanel(page, "Deleted");
  const hidden = panel.getByRole("list", { name: "Hidden on this page" });
  const deleted = panel.getByRole("list", { name: "Deleted on this page" });
  await expect(hidden.getByRole("listitem")).toHaveText([/^Filters/]);
  await expect(deleted.getByRole("listitem")).toHaveText([/^List.*Deleted by/]);
  await saveAndExit(page);
  await startEditing(page);
  // The editor reopens in its default view (FLOW-536): open the Deleted panel again.
  await openPanel(page, "Deleted");
  await hidden.getByRole("button", { name: "Show Filters" }).click();
  await deleted.getByRole("button", { name: "Restore List" }).click();
  await expect(namedBlock(page, KEY, "Filters")).toHaveAttribute("aria-label", /row 1, column 1/);
  await expect(namedBlock(page, KEY, "List")).toHaveAttribute("aria-label", /row 1, column 2/);
  await expect(panel.getByRole("heading", { name: "Hidden (0)" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Deleted (0)" })).toBeVisible();
  await saveAndExit(page);
  expect((await stored(KEY))!.blocks.filter((block) => (block.kind === "builtin" && block.hidden) || block.deleted)).toEqual([]);
});

test("FLOW-466 AC5: Reset this page restores the code layout after the confirmation", async ({ page }) => {
  await seedBar(page);
  await startEditing(page);
  await resetPage(page);
  await saveAndExit(page);
  expect(await stored(KEY)).toBeUndefined();
});

// ---- FLOW-466: the Words panel ----------------------------------------------------------------

test("FLOW-466 AC2: the Words panel lists Upcoming tasks (was Tasks), and Use original reverts it", async ({ page }) => {
  await browserDb((db) => db.insert(uiCopy).values({ key: "task-lists.task-dashboard-page.tasks", text: "Upcoming tasks" }));
  await page.goto("/#/tasks");
  await expect(page.getByRole("heading", { level: 1, name: "Upcoming tasks" })).toBeVisible();
  await startEditing(page);
  const words = await openPanel(page, "Words");
  const changed = words.getByRole("region", { name: "Changed on this page" });
  const entry = changed.getByRole("listitem").filter({ hasText: "Upcoming tasks" });
  await expect(entry).toContainText("Was “Tasks”");
  // Search finds words on the page; a result opens them in place.
  await words.getByRole("searchbox", { name: "Search wording on this page" }).fill("upcoming");
  await words.getByRole("list", { name: "Wording found" }).getByRole("button", { name: /Upcoming tasks/ }).click();
  await expect(page.getByRole("dialog", { name: "Edit text" })).toBeVisible();
  await page.getByRole("dialog", { name: "Edit text" }).getByRole("button", { name: "Done" }).click();
  await entry.getByRole("button", { name: "Use original for Upcoming tasks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
  await saveAndExit(page);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Tasks" })).toBeVisible();
});

// ---- FLOW-466: the Menu panel ---------------------------------------------------------------

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Main" });
const headingOrder = async (page: Page) => (await sidebar(page).getByRole("link").allTextContents()).map((text) => text.replace(/Hidden$/, "").trim());

test("FLOW-466 AC3: dragging Kitchen above Inventory reorders the sidebar for everyone after Save", async ({ page, browser }) => {
  await page.goto("/#/");
  await startEditing(page);
  const menu = await openPanel(page, "Menu");
  const heading = (name: string) => menu.getByRole("listitem").filter({ has: page.getByRole("button", { name, exact: true }) }).first();
  await heading("Kitchen").dragTo(heading("Inventory"), { sourcePosition: { x: 6, y: 10 }, targetPosition: { x: 6, y: 10 } });
  await expect(menu.getByRole("status")).toHaveText("Kitchen is now above Inventory.");
  await saveAndExit(page);
  let order = await headingOrder(page);
  expect(order.indexOf("Kitchen")).toBeLessThan(order.indexOf("Inventory"));

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/");
  await expect(sidebar(other).getByRole("link").first()).toBeVisible();
  order = await headingOrder(other);
  if (order.includes("Kitchen") && order.includes("Inventory")) expect(order.indexOf("Kitchen")).toBeLessThan(order.indexOf("Inventory"));
  await context.close();
});

test("FLOW-466 AC4: a tab's Who sees this, set to hide it from Staff, hides it for Staff", async ({ page, browser }) => {
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: staff.id });
  await other.goto("/#/tasks");
  const dashboardTabs = (p: Page) => p.getByRole("navigation", { name: "Dashboard pages" });
  await expect(dashboardTabs(other).getByRole("link", { name: "Tasks", exact: true })).toBeVisible();

  await page.goto("/#/");
  await startEditing(page);
  const menu = await openPanel(page, "Menu");
  await menu.getByRole("button", { name: "Dashboard › Tasks", exact: true }).click();
  const who = menu.getByRole("group", { name: "Who sees Dashboard › Tasks" });
  await who.getByRole("checkbox", { name: "Staff", exact: true }).uncheck();
  await saveAndExit(page);

  await other.reload();
  await expect(dashboardTabs(other).getByRole("link", { name: "Tasks", exact: true })).toHaveCount(0);
  await context.close();
});

// ---- FLOW-464: deleting headings and text ----------------------------------------------------

test("FLOW-464 AC1: a renamed card heading and the page heading both delete, stay deleted for everyone, and Restore brings each back", async ({ page, browser }) => {
  await browserDb((db) => db.insert(uiCopy).values({ key: "layout.block-heading.inventory-bar.filters", text: "Bar filters" }));
  await seedBar(page);
  await expect(viewBlock(page, KEY, "filters").getByRole("heading", { name: "Bar filters" })).toBeVisible();
  await startEditing(page);
  // The heading's words: the wording editor's Delete text.
  await editBlock(page, KEY, "filters").getByText("Bar filters", { exact: true }).dblclick();
  await page.getByRole("dialog", { name: "Edit text" }).getByRole("button", { name: "Delete text" }).click();
  await expect(editBlock(page, KEY, "filters").getByRole("heading", { name: "Bar filters" })).toHaveCount(0);
  // A heading with its own chrome: Delete heading.
  await selectElement(page, "Page heading");
  await page.getByRole("toolbar", { name: "Page heading tools" }).getByRole("button", { name: "Delete Page heading" }).click();
  await page.getByRole("dialog", { name: "Delete Page heading?" }).getByRole("button", { name: "Confirm" }).click();
  await saveAndExit(page);
  const doc = (await stored(KEY))!;
  expect(doc.texts?.["layout.block-heading.inventory-bar.filters"]?.deleted).toBeTruthy();
  expect(doc.headers?.["page-title"]?.deleted).toBeTruthy();

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto(PATH);
  await expect(viewBlock(other, KEY, "list")).toBeVisible();
  await expect(other.getByRole("heading", { name: "Bar filters" })).toHaveCount(0);
  await expect(other.getByRole("heading", { level: 1 })).toHaveCount(0);
  await context.close();

  await startEditing(page);
  const deleted = (await openPanel(page, "Deleted")).getByRole("list", { name: "Deleted on this page" });
  await deleted.getByRole("button", { name: "Restore “Bar filters” in Filters" }).click();
  await deleted.getByRole("button", { name: "Restore Page heading" }).click();
  await saveAndExit(page);
  await expect(viewBlock(page, KEY, "filters").getByRole("heading", { name: "Bar filters" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("FLOW-464 AC2: a new card, table and note start with no heading", async ({ page }) => {
  await seedBar(page);
  await startEditing(page);
  // Each new element is selected with its inspector in front (FLOW-459); the
  // rail brings the Add panel's tab back (FLOW-486).
  for (const [tile, where] of [["Rows", "row 2, column 1"], ["Note", "row 2, column 2"]] as const) {
    await (await openPanel(page, "Add")).getByRole("button", { name: tile, exact: true }).click();
    await emptyCell(page, where).click();
  }
  // No empty cell left: it goes into a new row at the bottom at once.
  await (await openPanel(page, "Add")).getByRole("button", { name: "Table", exact: true }).click();
  await expect(blockFrames(page)).toHaveCount(5);
  for (const prefix of ["card-", "note"]) {
    for (const frame of await editGrid(page, KEY).locator(`[data-block-id^=${prefix}]`).all())
      await expect(frame.getByRole("heading")).toHaveCount(0);
  }
  await saveAndExit(page);
  const cards = (await stored(KEY))!.blocks.filter((block) => block.kind === "card");
  expect(cards.map((block) => block.kind === "card" && block.card.title)).toEqual(["", ""]);
  // A card without a heading still has a name for screen readers.
  await expect(page.locator(`[data-card-id="${cards[0].id}"]`)).toHaveAttribute("aria-label", "Rows");
});

test("FLOW-464 AC3: unrenamed Heading placeholders and Heading-titled cards show nothing; a renamed one stays", async ({ page }) => {
  await browserDb((db) => db.insert(uiCopy).values({ key: "layout.block-heading.inventory-bar.filters", text: "Notes - proposal contract payment beo" }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PATH);
  const legacy = { kind: "card" as const, id: "card-1", x: 1, y: 1, w: 1, h: 1, card: { title: "Heading", source: { type: "list" as const, list: "events" as const }, limit: 5, filters: [], display: { type: "table" as const, columns: [{ key: "title" }] } } };
  expect((await putLayout(page, KEY, rowsDoc([row([5000, 5000], 3000), row([5000, 5000], 3000)], [builtin("filters", 0, 0), builtin("list", 1, 0), legacy]))).status).toBe(200);
  await page.reload();
  await expect(viewBlock(page, KEY, "filters").getByRole("heading", { name: "Notes - proposal contract payment beo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Heading", exact: true })).toHaveCount(0);
  await expect(page.locator('[data-card-id="card-1"]')).toHaveAttribute("aria-label", "Rows");
});

test("FLOW-464 AC4, AC5: a field box's label hides while its value stays, a table's header row hides, and record values offer no Delete", async ({ page }) => {
  const member = seedUsers.find((user) => user.role === "staff")!;
  await page.goto(`/#/staff/${member.id}`);
  await startEditing(page);
  const content = await blockTab(page, "Name", "Content");
  await content.getByRole("checkbox", { name: "Show the field's label" }).uncheck();
  // A record value: no wording editor, so no Delete text.
  await page.getByText(member.name, { exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Edit text" })).toHaveCount(0);
  await saveAndExit(page);
  await expect(page.getByText(member.name, { exact: true }).first()).toBeVisible();
  await expect(page.locator(".layout-box small.sr-only").first()).toBeAttached();

  await page.goto("/#/staff");
  await startEditing(page);
  const table = await tableSettings(page);
  await table.getByRole("checkbox", { name: "Show the header row" }).uncheck();
  await saveAndExit(page);
  await expect(page.locator("table thead").first()).toHaveClass(/sr-only/);
  await expect(editorBar(page)).toHaveCount(0);
});

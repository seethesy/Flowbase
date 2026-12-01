import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { fallGala, juniper, lead } from "../fixtures";
import { seedLeads, seedRecords } from "../database";
import { choose } from "../dropdown";
import type { Locator } from "@playwright/test";
import { boxOf, builtin, edit, gridDoc, putLayout, save, screenHeight, viewBlock, type Box } from "./page-grid-helpers";

// On the real Worker and database:
// - FLOW-389: a card is its row's set height at least and grows only for its
//   own content; field boxes never overlap, clip their values or sit under the
//   edit controls, and no delete icon floats outside a box;
// - FLOW-390: card boxes on the card's own grid (columns, rows, merge, exact
//   cells, keyboard), version 3 pixel boxes converting, phones keeping columns;
// - FLOW-388: record Edit mode turns each shown field box into its input where
//   it shows, and saves edits from two cards in one request;
// - FLOW-392: record-list cards have a pencil; a fixed card says why.

// Sees every lead, without layout.edit.
const manager = seedUsers.find((user) => user.role === "sales_manager")!;
const LEAD_KEY = "leads.detail";

const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1;
const boxes = async (locator: Locator) => Promise.all((await locator.all()).map(boxOf));
// Every match's box at one moment, in viewport coordinates: the editor may sit
// in a scrolling cell, so boxes are measured without scrolling between them.
const rects = (locator: Locator): Promise<(Box & { name: string })[]> =>
  locator.evaluateAll((elements) => elements.map((element) => {
    const box = element.getBoundingClientRect();
    const frame = element.closest("[data-box-id]")?.getAttribute("data-box-id") ?? "";
    return { x: box.x, y: box.y, width: box.width, height: box.height, name: `${element.className} ${element.getAttribute("aria-label") ?? ""} ${frame}` };
  }));

// Version 3 boxes like the reported lead page: pixel tops and heights on 12
// columns, some overlapping and too short for their values.
const v3Boxes = [
  { id: "field-1", kind: "field", field: "name", x: 0, y: 0, w: 6, h: 30 },
  { id: "field-2", kind: "field", field: "email", x: 6, y: 0, w: 6, h: 30 },
  { id: "field-3", kind: "field", field: "eventName", x: 0, y: 36, w: 6, h: 30 },
  { id: "field-4", kind: "field", field: "eventDate", x: 6, y: 30, w: 6, h: 30 },
  { id: "field-5", kind: "field", field: "eventType", x: 0, y: 72, w: 6, h: 24 },
  { id: "field-6", kind: "field", field: "guestCount", x: 3, y: 80, w: 6, h: 24 },
  { id: "field-7", kind: "field", field: "location", x: 0, y: 110, w: 12, h: 20 },
];
// Lead details (tall) beside Notes (short) in one 10% row; the rest below.
const sideBySide = (fieldBoxes: unknown) => ({
  ...gridDoc([6000, 4000], [1000], [builtin("lead-facts", 0, 0), builtin("notes", 1, 0)]),
  version: 3,
  fieldBoxes: { "lead-facts": { boxes: fieldBoxes } },
});

async function seedLead(page: Page, doc: unknown, overrides = {}) {
  const record = lead({ name: "Synthetic Couple Wedding", location: "Barn at Synthetic Farms, Long Road, VA", eventName: "Synthetic Couple Wedding", ...overrides });
  await seedLeads([record]);
  await page.goto(`/#/leads/${record.id}`);
  expect((await putLayout(page, LEAD_KEY, doc)).status).toBe(200);
  await page.reload();
  return record;
}

for (const width of [1280, 1920])
  test(`a card keeps its own height, and boxes never overlap, clip or sit under controls at ${width}px (FLOW-389 AC1–AC4, FLOW-390 AC2, AC3)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seedLead(page, sideBySide(v3Boxes));

    // AC1: Notes ends at max(its row height, its own content), not at Lead details' bottom.
    const facts = await boxOf(viewBlock(page, LEAD_KEY, "lead-facts"));
    const notes = await boxOf(viewBlock(page, LEAD_KEY, "notes"));
    const row = (await screenHeight(page)) * 0.1;
    expect(notes.height).toBeGreaterThanOrEqual(row - 1);
    expect(notes.height).toBeLessThan(facts.height - 20);

    // View mode: every converted box shows, none overlaps, no value is cut off (AC3).
    const card = page.locator('[data-field-card="lead-facts"]');
    const viewBoxes = card.locator("[data-box-id]");
    await expect(viewBoxes).toHaveCount(v3Boxes.length);
    const placed = await boxes(viewBoxes);
    for (const [i, a] of placed.entries()) for (const b of placed.slice(i + 1)) expect(intersects(a, b)).toBe(false);
    for (const box of await viewBoxes.all()) {
      const outer = await boxOf(box);
      for (const part of await box.locator("small, strong").all()) expect(inside(await boxOf(part), outer)).toBe(true);
      expect(await box.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    }

    // Edit mode (AC2): no control covers a box's label or value, no two boxes
    // overlap, and every delete icon sits in a box's bar or a heading's line (AC4).
    await edit(page);
    const editor = page.getByRole("group", { name: "Fields of lead-facts", exact: true });
    const frames = editor.locator(".layout-card-box-frame");
    await expect(frames).toHaveCount(v3Boxes.length);
    const contents = await rects(editor.locator(".layout-card-box-frame > .layout-box"));
    const framed = await rects(frames);
    for (const [i, a] of framed.entries()) for (const b of framed.slice(i + 1)) expect(intersects(a, b)).toBe(false);
    const controls = await rects(editor.locator(".layout-box-bar, .layout-track-controls, .layout-divider"));
    for (const control of controls)
      for (const content of contents)
        expect(intersects(control, content), `${JSON.stringify(control)} over ${JSON.stringify(content)}`).toBe(false);
    for (const content of await editor.locator(".layout-card-box-frame > .layout-box").all())
      expect(await content.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    const section = card.locator("xpath=ancestor::section[1]");
    for (const trash of await section.locator("button.layout-delete").all())
      expect(await trash.evaluate((element) => Boolean(element.closest(".layout-card-box-frame, .layout-header")))).toBe(true);
  });

test("an Admin adds a column, sets it to 30%, merges two cells and places a field there by keyboard; every viewer sees it (FLOW-390 AC1, AC4)", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const record = await seedLead(page, { ...gridDoc([10000], [3000], [builtin("lead-facts", 0, 0)]) });
  await edit(page);
  const editor = page.getByRole("group", { name: "Fields of lead-facts", exact: true });
  const toolbar = editor.getByRole("toolbar");
  await editor.getByRole("button", { name: "Add column right of column 2", exact: true }).click();
  await toolbar.getByRole("button", { name: "Apply", exact: true }).click();
  const width = editor.getByRole("textbox", { name: "Column 3 width (%)" });
  await width.fill("30");
  await width.press("Enter");
  await expect(editor.getByRole("textbox", { name: "Column 3 width (%)" })).toHaveValue("30");

  // Keyboard only: select column 3's first two cells and merge them.
  const first = editor.locator('[data-empty-cell="2,0"]');
  await first.focus();
  await first.press("Shift+ArrowDown");
  await toolbar.getByRole("button", { name: "Merge", exact: true }).focus();
  await page.keyboard.press("Enter");
  await toolbar.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(editor.locator('[data-empty-cell="2,0"]')).toHaveClass(/is-merged/);

  // Place Channel (not on the card yet) in the merged area.
  await choose(toolbar.getByRole("combobox", { name: "Add field" }), { label: "Channel" });
  await editor.locator('[data-empty-cell="2,0"]').focus();
  await page.keyboard.press("Enter");
  const channel = editor.locator(".layout-card-box-frame").filter({ hasText: "Channel" });
  await expect(channel).toHaveAttribute("data-slot", "2,0");

  // Move the lead's name ("Client") one cell right with the keyboard: it swaps with Email.
  const name = editor.locator(".layout-card-box-frame").filter({ hasText: /^Client/ }).first();
  await name.focus();
  await name.press("Enter");
  await name.press("ArrowRight");
  await name.press("Enter");
  await expect(editor.locator('[data-slot="1,0"]')).toContainText("Client");
  await save(page);

  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: manager.id });
  await other.setViewportSize({ width: 1440, height: 900 });
  await other.goto(`/#/leads/${record.id}`);
  const card = other.locator('[data-field-card="lead-facts"] .layout-boxes');
  await expect(card.locator("[data-box-id]").filter({ hasText: "Channel" })).toHaveAttribute("style", /grid-area: 1 \/ 3 \/ span 2 \/ span 1/);
  const cols = await card.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").map(parseFloat));
  const total = cols.reduce((a, b) => a + b, 0);
  expect(Math.abs(cols[2] / total - 0.3)).toBeLessThan(0.01);
  await context.close();
});

test("a phone keeps the card's columns (FLOW-390 AC5)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedLead(page, {
    ...gridDoc([10000], [3000], [builtin("lead-facts", 0, 0)]),
    fieldBoxes: { "lead-facts": { grid: { cols: [5000, 5000], rows: [600], regions: [] }, boxes: [
      { id: "field-1", kind: "field", field: "name", x: 0, y: 0, w: 1, h: 1 },
      { id: "field-2", kind: "field", field: "email", x: 1, y: 0, w: 1, h: 1 },
    ] } },
  });
  const card = page.locator('[data-field-card="lead-facts"]');
  const [name, email] = [await boxOf(card.locator('[data-box-id="field-1"]')), await boxOf(card.locator('[data-box-id="field-2"]'))];
  expect(Math.abs(name.y - email.y)).toBeLessThanOrEqual(1);
  expect(email.x).toBeGreaterThan(name.x + name.width - 1);
});

test("event Edit mode: a field moved into a This record card is edited there, a hidden one has no input, both cards save in one request (FLOW-388 AC1, AC2, AC5)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const doc = {
    ...gridDoc([10000], [4000, 2000], [builtin("details", 0, 0)]),
    blocks: [
      builtin("details", 0, 0),
      { kind: "card", id: "card-1", x: 0, y: 1, w: 1, h: 1, card: { title: "Client Details", source: { type: "record" }, filters: [], limit: 10,
        display: { type: "boxes", grid: { cols: [10000], rows: [600], regions: [] }, boxes: [{ id: "field-1", kind: "field", field: "guestCount", x: 0, y: 0, w: 1, h: 1 }] } } },
    ],
    fieldBoxes: { "event-facts": { grid: { cols: [5000, 5000], rows: [600, 600], regions: [] }, boxes: [
      { id: "field-1", kind: "field", field: "title", x: 0, y: 0, w: 1, h: 1 },
      { id: "field-2", kind: "field", field: "date", x: 1, y: 0, w: 1, h: 1 },
      { id: "field-3", kind: "field", field: "address", x: 0, y: 1, w: 1, h: 1 },
    ] } },
  };
  expect((await putLayout(page, "events.detail", doc)).status).toBe(200);
  await page.reload();
  const facts = page.locator('[data-field-card="event-facts"]');
  const clientCard = page.locator('[data-card-id="card-1"]');
  await expect(clientCard).toBeVisible();

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  // AC1: Guests is edited in the Client Details card, not in Event details.
  await expect(clientCard.getByRole("spinbutton", { name: "Guests" })).toBeVisible();
  await expect(facts.getByRole("spinbutton", { name: "Guests" })).toHaveCount(0);
  // AC2: Dress code isn't shown anywhere, so it has no input.
  await expect(page.getByLabel("Dress code")).toHaveCount(0);
  // AC5: edits in two cards, one request.
  const writes: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/events\/[^/]+$/.test(request.url()) && ["PUT", "PATCH"].includes(request.method())) writes.push(request.url());
  });
  await clientCard.getByRole("spinbutton", { name: "Guests" }).fill("140");
  await facts.getByRole("textbox", { name: "Address" }).fill("200 Synthetic Ave, Arlington, VA");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(clientCard.getByText("140", { exact: true })).toBeVisible();
  await expect(facts.getByText("200 Synthetic Ave, Arlington, VA")).toBeVisible();
  expect(writes).toHaveLength(1);

  // Cancel discards both.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await clientCard.getByRole("spinbutton", { name: "Guests" }).fill("9");
  await facts.getByRole("textbox", { name: "Address" }).fill("Nowhere");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Cancel", exact: true }).first().click();
  await expect(clientCard.getByText("140", { exact: true })).toBeVisible();
  await expect(facts.getByText("200 Synthetic Ave, Arlington, VA")).toBeVisible();
});

test("lead Edit mode follows the layout: inputs where fields show, none for a hidden one, one request (FLOW-388 AC3 lead, AC5, AC6)", async ({ page }) => {
  const doc = {
    ...gridDoc([10000], [4000, 2000], [builtin("lead-facts", 0, 0)]),
    blocks: [
      builtin("lead-facts", 0, 0),
      { kind: "card", id: "card-1", x: 0, y: 1, w: 1, h: 1, card: { title: "Event basics", source: { type: "record" }, filters: [], limit: 10,
        display: { type: "boxes", grid: { cols: [5000, 5000], rows: [600], regions: [] }, boxes: [
          { id: "field-1", kind: "field", field: "eventType", x: 0, y: 0, w: 1, h: 1 },
          { id: "field-2", kind: "field", field: "status", x: 1, y: 0, w: 1, h: 1 },
        ] } } },
    ],
    fieldBoxes: { "lead-facts": { grid: { cols: [5000, 5000], rows: [600], regions: [] }, boxes: [
      { id: "field-1", kind: "field", field: "name", x: 0, y: 0, w: 1, h: 1 },
      { id: "field-2", kind: "field", field: "guestCount", x: 1, y: 0, w: 1, h: 1 },
    ] } },
  };
  await seedLead(page, doc, { guestCount: 80, eventType: "Wedding" });
  const card = page.locator('[data-card-id="card-1"]');
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Location" })).toHaveCount(0);
  // The status shows as its value: the heading has the status control (AC6).
  await expect(card.locator('[data-box-id="field-2"]').getByRole("combobox")).toHaveCount(0);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/leads\/[^/]+$/.test(request.url()) && ["PUT", "PATCH"].includes(request.method())) writes.push(request.url());
  });
  await card.getByRole("textbox", { name: "Event type" }).fill("Anniversary");
  await page.locator('[data-field-card="lead-facts"]').getByRole("spinbutton", { name: "Guests" }).fill("95");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByText("Anniversary")).toBeVisible();
  await expect(page.locator('[data-field-card="lead-facts"]').getByText("95", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("record-list cards have a pencil and save their setup; a fixed card says why (FLOW-392 AC1, AC3)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/");
  await edit(page);
  await page.getByRole("button", { name: "Edit My Tasks", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Card builder" });
  await expect(builder.getByRole("spinbutton", { name: "Row limit" })).toHaveValue("10");
  await builder.getByRole("spinbutton", { name: "Row limit" }).fill("5");
  await builder.getByRole("button", { name: "Save card" }).click();
  await save(page);
  await expect(page.locator('[data-card-id="my-tasks"]')).toBeVisible();

  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/clients/${juniper().id}`);
  await edit(page);
  await expect(page.getByRole("button", { name: "Edit Events", exact: true })).toBeVisible();
  const note = page.locator('[data-block-id="files"] .layout-fixed-note');
  await note.focus();
  await expect(note.locator(".layout-fixed-note__text")).toBeVisible();
  await expect(note).toContainText("This card's content can't be changed here. It holds files");
});

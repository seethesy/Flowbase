import { test, expect, type Page } from "../auth-fixture";
import { juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import * as s from "../../../worker/db/schema";
import { builtin, gridDoc, putLayout } from "./page-grid-helpers";
import { answerDialog } from "../dialog";

// FLOW-413: the client, venue and vendor pages edit in place, following the
// page layout as the event and lead pages do (FLOW-388): a field moved into a
// "This record" card is edited there, a field no box shows has no input, and
// edits in two cards save in one request; Cancel discards them.
const venueId = "d0000000-0000-4000-8000-000000000413";
const vendorId = "e0000000-0000-4000-8000-000000000413";

// A page layout: the field card shows `facts`; a "This record" card shows `moved`.
const layoutWith = (factsCard: string, factsBlock: string, facts: string[], moved: string) => ({
  ...gridDoc([10000], [4000, 2000], [builtin(factsBlock, 0, 0)]),
  blocks: [
    builtin(factsBlock, 0, 0),
    { kind: "card", id: "card-1", x: 0, y: 1, w: 1, h: 1, card: { title: "Moved here", source: { type: "record" }, filters: [], limit: 10,
      display: { type: "boxes", grid: { cols: [10000], rows: [600], regions: [] }, boxes: [{ id: "field-1", kind: "field", field: moved, x: 0, y: 0, w: 1, h: 1 }] } } },
  ],
  fieldBoxes: { [factsCard]: { grid: { cols: [5000, 5000], rows: [600], regions: [] }, boxes: facts.map((field, i) => ({ id: `field-${i + 1}`, kind: "field", field, x: i, y: 0, w: 1, h: 1 })) } },
});

async function checkEditMode(
  page: Page,
  {
    api,
    factsCard,
    moved,
    movedValue,
    facts,
    factsValue,
    hidden,
  }: { api: RegExp; factsCard: string; moved: string; movedValue: string; facts: string; factsValue: string; hidden: string },
) {
  const factsLocator = page.locator(`[data-field-card="${factsCard}"]`);
  const card = page.locator('[data-card-id="card-1"]');
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  // AC1: the moved field's input is in the card, not in the field card.
  await expect(card.getByLabel(moved, { exact: true })).toBeVisible();
  await expect(factsLocator.getByLabel(moved, { exact: true })).toHaveCount(0);
  // AC2: a field no box shows has no input.
  await expect(page.getByLabel(hidden, { exact: true })).toHaveCount(0);
  // AC4: edits in two cards, one request.
  const writes: string[] = [];
  page.on("request", (request) => {
    if (api.test(request.url()) && ["PUT", "PATCH"].includes(request.method())) writes.push(request.url());
  });
  await card.getByLabel(moved, { exact: true }).fill(movedValue);
  await factsLocator.getByLabel(facts, { exact: true }).fill(factsValue);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByText(movedValue, { exact: true })).toBeVisible();
  await expect(factsLocator.getByText(factsValue, { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);

  // Cancel discards both.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await card.getByLabel(moved, { exact: true }).fill("Discarded");
  await factsLocator.getByLabel(facts, { exact: true }).fill("Discarded too");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await answerDialog(page, "Discard");
  await expect(card.getByText(movedValue, { exact: true })).toBeVisible();
  await expect(factsLocator.getByText(factsValue, { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
}

test("client Edit mode follows the layout (FLOW-413 AC1, AC2, AC4)", async ({ page }) => {
  await seedRecords({ clients: [juniper()] });
  await page.goto(`/#/clients/${juniper().id}`);
  expect((await putLayout(page, "clients.detail", layoutWith("client-facts", "client-facts", ["name", "kind"], "notes"))).status).toBe(200);
  await page.reload();
  await checkEditMode(page, {
    api: /\/api\/clients\/[^/]+$/,
    factsCard: "client-facts",
    moved: "Notes",
    movedValue: "Prefers email",
    facts: "Name",
    factsValue: "Juniper Holdings",
    hidden: "Salesperson",
  });
});

test("venue Edit mode follows the layout (FLOW-413 AC1, AC2, AC4)", async ({ page }) => {
  await browserDb(async (db) => {
    await db.insert(s.venues).values({ id: venueId, name: "The Glasshouse", address: "100 Garden Way" });
  });
  await page.goto(`/#/venues/${venueId}`);
  expect((await putLayout(page, "venues.detail", layoutWith("venue-facts", "venue-facts", ["name", "address"], "parkingNotes"))).status).toBe(200);
  await page.reload();
  await checkEditMode(page, {
    api: /\/api\/venues\/[^/]+$/,
    factsCard: "venue-facts",
    moved: "Parking notes",
    movedValue: "Lot B after 5 pm",
    facts: "Address",
    factsValue: "200 Garden Way",
    hidden: "Load-in notes",
  });
});

test("vendor Edit mode follows the layout (FLOW-413 AC1, AC2, AC4)", async ({ page }) => {
  await browserDb(async (db) => {
    await db.insert(s.vendors).values({ id: vendorId, name: "Imperio", type: "food_distributor" });
  });
  await page.goto(`/#/vendors/${vendorId}`);
  expect((await putLayout(page, "vendors.detail", layoutWith("vendor-facts", "vendor-facts", ["name", "orderCutoff"], "notes"))).status).toBe(200);
  await page.reload();
  await checkEditMode(page, {
    api: /\/api\/vendors\/[^/]+$/,
    factsCard: "vendor-facts",
    moved: "Notes",
    movedValue: "Ask for Dana",
    facts: "Order cutoff",
    factsValue: "Tuesday 2 pm",
    hidden: "Vendor portal URL",
  });
});

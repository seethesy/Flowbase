import { inArray } from "drizzle-orm";
import { test, expect, type Page } from "../auth-fixture";
import { browserDb, seedLeads, seedRecords } from "../database";
import { fallGala, juniper, lead } from "../fixtures";
import { uiLayout } from "../../../worker/db/schema";
import { pressFrame } from "./page-grid-helpers";
import { startEditing, cancelEditing, saveAndExit, saveChanges, inspectorTab } from "../live-edit";

// FLOW-322 AC5, extending layout-every-screen.spec.ts: every screen's page
// grids enter live edit with their guides drawn, take an edit, and save as
// version 6 without a validation error. Print, sign-in and offline screens
// have no page grid (FLOW-283).

const screens = [
  "/", "/leads", "/leads/dashboard", "/leads/contracts", "/leads/payment", "/clients", "/contracts", "/proposals", "/sales", "/sales/reports",
  "/sales/overview", "/sales/time-tracking", "/marketing/overview", "/documents/overview", "/reports/overview",
  // FLOW-340/341: the new Sales and Marketing tabs.
  "/sales/past-events", "/sales/past-events?view=lost", "/sales/network", "/sales/network?view=venues",
  "/sales/network?view=corporate", "/sales/network?view=industry", "/sales/analytics", "/sales/analytics?view=reports",
  "/sales/analytics?view=marketing", "/marketing/socials", "/marketing/movies", "/marketing/other-events", "/marketing/seo",
  "/marketing/website", "/marketing/analytics",
  "/inventory", "/inventory/order", "/inventory/orders", "/purchasing", "/inventory/low-stock", "/kitchen/orders",
  "/approvals", "/kitchen/ingredients", "/inventory/bar", "/inventory/master", "/inventory/counts",
  "/recipes", "/kitchen/overview", "/kitchen/menus", "/recipes/client", "/events", "/events/overview", "/calendar",
  "/beos", "/day-of", "/production", "/venues", "/vendors", "/staff", "/staffing/schedule", "/staffing/payroll",
  "/marketing", "/kitchen/photos", "/documents", "/profile", "/tasks", "/tasks/all", "/tasks/templates", "/sops",
  "/reports", "/settings", "/settings?view=staff", "/settings?view=lists", "/settings?view=events", "/settings?view=inventory",
  "/settings?view=imports", "/settings?view=connections", "/settings?view=history",
  // Not /settings/collector or /reports/operations (which shows the collector's
  // health): their SMS outbox endpoint has no shared response contract yet,
  // which the fixture rejects on any visit.
  // FLOW-471/472/475: Users, Roles & permissions, Fields, Locations, Categories,
  // Imports and Archived are cards on the Staff, History and (FLOW-626) Lists,
  // Events, Inventory and Imports tabs.
  "/settings/usage", "/settings/operations",
];

async function editAndSave(page: Page, path: string) {
  await page.goto(`/#${path}`);
  await startEditing(page);
  const grids = page.locator(".page-grid-editing");
  await expect(grids.first(), path).toBeVisible();
  const keys: string[] = [];
  for (const grid of await grids.all()) {
    const key = (await grid.getAttribute("data-page-layout"))!;
    keys.push(key);
    // The guides: a frame with each row's labels (FLOW-458).
    const frame = grid.locator("> .page-grid-frame");
    await expect(frame, key).toBeVisible();
    await expect(frame.locator("> .grid-row > .layout-line-guides .layout-row-label").first(), key).toBeAttached();
    // An edit to save: Show on phones off for the grid's first block, from
    // its inspector's Layout tab (FLOW-459).
    const block = frame.locator("> .grid-line > [data-block-id]").first();
    if (await block.count()) {
      await pressFrame(block);
      const toggle = (await inspectorTab(page, "Layout")).getByRole("checkbox", { name: "Show on phones" });
      if (await toggle.count()) await toggle.click();
    }
  }
  if (await saveChanges(page).isEnabled()) {
    await saveAndExit(page);
    await expect(page.getByRole("alert").filter({ hasText: /layout|grid|cell|row|column/i }), path).toHaveCount(0);
  } else await cancelEditing(page);
  const saved = await browserDb((db) => db.select().from(uiLayout).where(inArray(uiLayout.pageKey, keys)));
  for (const row of saved) expect(row.layout.version, `${path} ${row.pageKey}`).toBe(8);
}

test("every main screen's page grids show guides and save as version 8 (AC5)", async ({ page, isMobile }) => {
  test.skip(isMobile, "One viewport is enough for this sweep.");
  test.setTimeout(10 * 60_000);
  for (const path of screens) await editAndSave(page, path);
});

test("record pages' page grids, nested event tab grids included, show guides and save as version 8 (AC5)", async ({ page, isMobile }) => {
  test.skip(isMobile, "One viewport is enough for this sweep.");
  test.setTimeout(5 * 60_000);
  const record = lead({ name: "Grid sweep lead" });
  await seedLeads([record]);
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  for (const path of [`/leads/${record.id}`, `/clients/${juniper().id}`, `/events/${fallGala().id}`]) await editAndSave(page, path);
});

import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { boxOf, edit, namedBlock, save, viewBlock } from "../settings/page-grid-helpers";

// FLOW-429: Event details, Notes and the Communication log are three cards,
// each its own block: placed, folded and saved on its own.
const KEY = "events.detail";
const card = (page: import("@playwright/test").Page, name: string) =>
  page.locator("section.panel", { has: page.getByRole("heading", { name, exact: true }) });

test("each card is its own block: Notes moves below the Communication log and stays after reload (AC1)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await expect(card(page, "Event details")).toBeVisible();
  await edit(page);
  for (const name of ["Event details", "Notes", "Communication log"]) await expect(namedBlock(page, KEY, name)).toHaveCount(1);
  const notes = namedBlock(page, KEY, "Notes");
  await notes.focus();
  await notes.press("Enter");
  await notes.press("ArrowDown");
  await notes.press("Enter");
  await save(page);
  await page.reload();
  await expect(viewBlock(page, KEY, "event-notes")).toBeVisible();
  const [details, log, moved] = await Promise.all([
    boxOf(viewBlock(page, KEY, "event-details")),
    boxOf(viewBlock(page, KEY, "communication-log")),
    boxOf(viewBlock(page, KEY, "event-notes")),
  ]);
  expect(log.y).toBeGreaterThan(details.y);
  expect(moved.y).toBeGreaterThan(log.y);
});

test("folding one of the three cards leaves the others open (AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await card(page, "Notes").getByRole("button", { name: "Fold Notes" }).click();
  await expect(card(page, "Notes").getByRole("button", { name: "Unfold Notes" })).toHaveAttribute("aria-expanded", "false");
  await expect(card(page, "Event details").getByRole("button", { name: "Fold Event details" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('[data-block-id="communication-log"], [data-hub-section="communication_log"]').first()).toBeVisible();
});

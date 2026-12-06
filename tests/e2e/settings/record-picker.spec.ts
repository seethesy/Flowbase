import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedRecords } from "../database";
import { fallGala, juniper } from "../fixtures";
import { seedUsers } from "../../../worker/db/seed";
import type { LayoutBlock } from "../../../shared/layout";
import { recordPickerSearchPath } from "../../../shared/record-picker";
import { editBlock, putLayout, row, rowsDoc, save, viewBlock } from "./page-grid-helpers";
import { inspectorTab, select, startEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";

// FLOW-585 on the real Worker and database: a Fields organizer off its
// source's record page lets each viewer pick the record it shows.

const DASHBOARD = "dashboard.home";
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;
// An event of the salesperson's own, beside Fall gala, which isn't theirs.
const springBrunch = () => ({
  ...fallGala(),
  id: "e0000000-0000-4000-8000-0000000000b2",
  title: "Spring brunch",
  date: "2027-04-10",
  startsAt: "2027-04-10T15:00:00.000Z",
  guestCount: 45,
  assignedSalespersonId: salesperson.id,
});

const eventFields = (picker?: boolean) =>
  ({
    kind: "card", id: "event-pick", x: 0, y: 0, w: 1, h: 1,
    card: {
      title: "Event details", source: { type: "list", list: "events" }, limit: 1, filters: [], ...(picker && { picker }),
      display: {
        type: "boxes",
        grid: { rows: [{ height: 60, cols: [5000, 5000], merges: [], stacks: [] }] },
        boxes: [{ id: "title", kind: "field", field: "title", x: 0, y: 0, w: 1, h: 1 }, { id: "guests", kind: "field", field: "guestCount", x: 1, y: 0, w: 1, h: 1 }],
      },
    },
  }) as unknown as LayoutBlock;

async function seed(page: Page, pageKey: string, picker?: boolean) {
  const result = await putLayout(page, pageKey, rowsDoc([row([10000], 3000)], [eventFields(picker)]));
  expect(result.status, JSON.stringify(result.body)).toBe(200);
}
const picker = (page: Page) => viewBlock(page, DASHBOARD, "event-pick").getByRole("combobox", { name: "Pick an event" });

test.beforeEach(async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala(), springBrunch()] });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/");
});

test("AC1, AC2: an Admin turns the picker on; typing part of a name and choosing it fills the fields, and a reload keeps it", async ({ page }) => {
  await seed(page, DASHBOARD);
  await page.reload();
  await startEditing(page);
  await select(page, editBlock(page, DASHBOARD, "event-pick"), "Event details");
  const content = await inspectorTab(page, "Content");
  await content.getByRole("checkbox", { name: "Show a record picker" }).check();
  await save(page);

  const card = viewBlock(page, DASHBOARD, "event-pick");
  await expect(card.getByRole("paragraph").filter({ hasText: "Pick an event" })).toBeVisible();
  await expect(card.locator(".layout-box--field")).toHaveCount(0);
  await expectNoCrowding(card.locator(".layout-record-picker"));
  await picker(page).click();
  await page.getByRole("searchbox", { name: "Search options" }).fill("gal");
  await page.getByRole("option", { name: "Fall gala", exact: true }).click();
  await expect(picker(page)).toHaveText("Fall gala");
  await expect(card.locator(".layout-box--field").filter({ hasText: "Guests" })).toContainText("120");

  await page.reload();
  await expect(picker(page)).toHaveText("Fall gala");
  await expect(card.locator(".layout-box--field").filter({ hasText: "Guests" })).toContainText("120");
});

test("AC3: an Events Fields organizer on an Event page isn't offered the picker", async ({ page }) => {
  await seed(page, "events.detail");
  await page.goto(`/#/events/${fallGala().id}`);
  await startEditing(page);
  await select(page, editBlock(page, "events.detail", "event-pick"), "Event details");
  const content = await inspectorTab(page, "Content");
  await expect(content.getByRole("combobox", { name: "Shows" })).toBeVisible();
  await expect(content.getByRole("checkbox", { name: "Show a record picker" })).toHaveCount(0);
});

test("AC4: a salesperson's picker lists only their own events", async ({ page, browser }) => {
  await seed(page, DASHBOARD, true);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const viewer = await context.newPage();
  await mockBrowserAuth(viewer, { userId: salesperson.id });
  await viewer.goto("/#/");
  await picker(viewer).click();
  await expect(viewer.getByRole("option", { name: "Spring brunch", exact: true })).toBeVisible();
  await expect(viewer.getByRole("option", { name: "Fall gala", exact: true })).toHaveCount(0);
  // The picker's own search, as the salesperson, has no Fall gala either.
  const titles = await viewer.evaluate(async (path) => {
    const token = JSON.parse(localStorage.getItem("sb-test-auth-token") ?? "{}").access_token as string;
    const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
    return ((await response.json()) as { title: string }[]).map((row) => row.title);
  }, recordPickerSearchPath("events", ""));
  expect(titles).toContain("Spring brunch");
  expect(titles).not.toContain("Fall gala");
  await context.close();
});

import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";
import { choose } from "../dropdown";
import { businessTimeToUtc } from "../../../shared/time";
import { startEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";

// Events › Overview on a phone (FLOW-820): a tap on a month day selects it and
// lists its entries in the day panel under the grid; a row opens the entry.
// Desktop chips still open the event at once.
test.use({ timezoneId: "America/Los_Angeles" });

const phone = { width: 390, height: 844 };
const at = (id: string, title: string, startTime: string) => ({
  ...fallGala(),
  id,
  title,
  date: "2026-09-17",
  startTime,
  endTime: null,
});
const gala = () => at(fallGala().id, "Fall gala", "17:00");
const breakfast = () => at("e0000000-0000-4000-8000-000000008201", "Board breakfast", "08:30");
const lunch = () => at("e0000000-0000-4000-8000-000000008202", "Sponsor lunch", "12:00");
const day = (page: import("@playwright/test").Page, date: string) => page.locator(`.fc-daygrid-day[data-date="${date}"]`);

test("tapping a day opens the day panel with its events in full; no event page opens (FLOW-820 AC1)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [gala(), breakfast(), lunch()] });
  await page.setViewportSize(phone);
  await page.goto("/#/events/overview?date=2026-09-17");
  // September doesn't hold today, so no day starts selected.
  await expect(page.getByTestId("calendar-day-panel")).toHaveCount(0);
  // The "+N" opens no popover: it selects its day.
  await day(page, "2026-09-17").locator(".fc-daygrid-more-link").click();
  await expect(page.locator(".fc-popover")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/events\/overview\?.*day=2026-09-17/);
  // Another day, then a tap on the day's first entry selects the day instead
  // of opening the event.
  await day(page, "2026-09-19").click();
  await expect(page).toHaveURL(/day=2026-09-19/);
  await day(page, "2026-09-17").locator(".fc-event").first().click();
  await expect(page).toHaveURL(/#\/events\/overview\?.*day=2026-09-17/);
  await expect(day(page, "2026-09-17")).toHaveClass(/calendar-day-selected/);
  const panel = page.getByTestId("calendar-day-panel");
  await expect(panel.getByRole("heading", { name: "Thu, Sep 17, 2026" })).toBeVisible();
  const rows = panel.getByRole("link");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(/8:30\s?AM\s*Board breakfast/);
  await expect(rows.nth(1)).toContainText(/12:00\s?PM\s*Sponsor lunch/);
  await expect(rows.nth(2)).toContainText(/5:00\s?PM\s*Fall gala/);
  await expect(rows.nth(2)).toContainText("Closed");
  // The panel sits under the month grid, above This week.
  const grid = (await page.locator(".calendar-panel").boundingBox())!;
  const box = (await panel.boundingBox())!;
  const thisWeek = (await page.getByTestId("calendar-this-week").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(grid.y + grid.height);
  expect(box.y + box.height).toBeLessThanOrEqual(thisWeek.y);
});

test("a row opens the event's page and Back returns to the same day (FLOW-820 AC2)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [gala(), breakfast()] });
  await page.setViewportSize(phone);
  await page.goto("/#/events/overview?date=2026-09-17");
  await day(page, "2026-09-17").click();
  const row = page.getByTestId("calendar-day-panel").getByRole("link", { name: /Fall gala/ });
  // A real link, so a long-press or a new tab works.
  await expect(row).toHaveAttribute("href", `#/events/${fallGala().id}`);
  await row.click();
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}$`));
  await page.goBack();
  await expect(page).toHaveURL(/day=2026-09-17/);
  await expect(day(page, "2026-09-17")).toHaveClass(/calendar-day-selected/);
  await expect(page.getByTestId("calendar-day-panel").getByRole("link", { name: /Fall gala/ })).toBeVisible();
});

test("an empty day says Nothing on this day; the panel closes with ✕ or a second tap, and changing month clears it (FLOW-820 AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [gala()] });
  await page.setViewportSize(phone);
  await page.goto("/#/events/overview?date=2026-09-17");
  await day(page, "2026-09-19").click();
  const panel = page.getByTestId("calendar-day-panel");
  await expect(panel.getByRole("heading", { name: "Sat, Sep 19, 2026" })).toBeVisible();
  await expect(panel).toContainText("Nothing on this day");
  await expect(panel.getByRole("link")).toHaveCount(0);
  // Tapping another day moves the selection.
  await day(page, "2026-09-17").click();
  await expect(panel.getByRole("heading", { name: "Thu, Sep 17, 2026" })).toBeVisible();
  await expect(day(page, "2026-09-19")).not.toHaveClass(/calendar-day-selected/);
  // ✕ closes it, and stays closed after a reload.
  await panel.getByRole("button", { name: "Close day" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/day=none/);
  await page.reload();
  await expect(page.locator(".fc-daygrid-day")).not.toHaveCount(0);
  await expect(panel).toHaveCount(0);
  // A second tap on the selected day closes it too.
  await day(page, "2026-09-17").click();
  await expect(panel).toBeVisible();
  await day(page, "2026-09-17").click();
  await expect(panel).toHaveCount(0);
  // Changing month clears the selection.
  await day(page, "2026-09-17").click();
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("heading", { name: "October 2026" })).toBeVisible();
  await expect(page).not.toHaveURL(/day=/);
  await expect(panel).toHaveCount(0);
});

test("today is selected when the month shown holds it", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/#/events/overview");
  await expect(page.locator(".fc-daygrid-day.calendar-day-selected")).toHaveCount(1);
  await expect(page.locator(".fc-daygrid-day.calendar-day-selected")).toHaveClass(/fc-day-today/);
  await expect(page.getByTestId("calendar-day-panel")).toBeVisible();
});

test("turning off the Tasks layer removes tasks from the day panel (FLOW-820 AC5)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [gala()] });
  await browserDb(async (db) => {
    const [task] = await db.insert(s.tasks).values({
      title: "Polish the chafing dishes",
      dueAt: businessTimeToUtc("2026-09-17", "10:00"),
      createdBy: seedUsers[0].id,
    }).returning();
    await db.insert(s.taskAssignees).values({ taskId: task.id, userId: seedUsers[0].id });
  });
  await page.setViewportSize(phone);
  await page.goto("/#/events/overview?date=2026-09-17");
  await day(page, "2026-09-17").click();
  const panel = page.getByTestId("calendar-day-panel");
  await expect(panel.getByRole("link", { name: /Task: Polish the chafing dishes/ })).toContainText("Tasks");
  await expect(panel.getByRole("link", { name: /Fall gala/ })).toBeVisible();
  await choose(page.getByRole("combobox", { name: "Layers" }), []);
  await expect(panel.getByRole("link", { name: /Polish the chafing dishes/ })).toHaveCount(0);
  await expect(panel.getByRole("link", { name: /Fall gala/ })).toBeVisible();
});

test("at 1280px an event chip still opens the event at once, uncrowded with the editor open (FLOW-820 AC4)", async ({ page, isMobile }) => {
  test.skip(isMobile, "A desktop width.");
  await seedRecords({ clients: [juniper()], events: [gala()] });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/events/overview?date=2026-09-17");
  await expect(page.getByTestId("calendar-day-panel")).toHaveCount(0);
  await expect(day(page, "2026-09-17")).not.toHaveClass(/calendar-day-selected/);
  await day(page, "2026-09-17").locator(".calendar-event", { hasText: "Fall gala" }).click();
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}$`));
  await page.goBack();
  await expect(page.getByRole("heading", { name: "September 2026" })).toBeVisible();
  await startEditing(page);
  await expectNoCrowding(page.locator(".calendar-toolbar"));
});

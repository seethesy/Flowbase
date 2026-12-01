import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { browserDb } from "../database";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";

// Staffing › Schedule (FLOW-410) on the real Worker and database.
const staffUser = seedUsers.find((user) => user.role === "staff")!;
const gala = "c4100000-0000-4000-8000-0000000000f1";
const brunch = "c4100000-0000-4000-8000-0000000000f2";
const today = utcToBusinessTime(new Date()).date;
const on = (days: number, time: string) => businessTimeToUtc(addLocalDays(today, days), time);

// A card by its title (with no saved layout the page has no grid frames).
const sectionOf = (page: import("@playwright/test").Page, title: string) =>
  page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) }).last();

async function seedShifts() {
  await browserDb(async (db) => {
    await db.insert(s.events).values([
      { id: gala, title: "Fall gala", startsAt: on(3, "17:00"), arrivesAt: on(3, "15:30") },
      { id: brunch, title: "Spring brunch", startsAt: on(10, "09:00") },
    ]);
    const [galaShift, brunchShift] = await db.insert(s.eventShifts).values([
      { eventId: gala, kind: "event_day", startsAt: on(3, "16:00"), endsAt: on(3, "23:00") },
      { eventId: brunch, kind: "event_day", startsAt: on(10, "08:30"), endsAt: on(10, "13:00") },
    ]).returning({ id: s.eventShifts.id });
    await db.insert(s.eventStaffSlots).values([
      { shiftId: galaShift.id, position: "Server", department: "service", assigneeId: staffUser.id },
      { shiftId: galaShift.id, position: "Bartender", department: "bar", assigneeId: null, sortOrder: 1 },
      { shiftId: brunchShift.id, position: "Server", department: "service", assigneeId: staffUser.id },
    ]);
  });
}

test("a staff member sees both upcoming shifts with 12-hour times, not All shifts, and the API refuses it (AC1, AC3)", async ({ browser }) => {
  await seedShifts();
  const context = await browser.newContext();
  const page = await context.newPage();
  await mockBrowserAuth(page, { userId: staffUser.id });
  const mineRequest = page.waitForRequest((request) => request.url().includes("/api/schedule/my-shifts"));
  await page.goto("/#/staffing/schedule");
  const authorization = (await mineRequest).headers().authorization ?? "";
  const mine = sectionOf(page, "My shifts");
  const galaRow = mine.getByRole("row", { name: /Fall gala/ });
  await expect(galaRow).toContainText("4:00 PM");
  await expect(galaRow).toContainText("11:00 PM");
  await expect(galaRow).toContainText("3:30 PM");
  await expect(mine.getByRole("row", { name: /Spring brunch/ })).toContainText("8:30 AM");
  await expect(mine.getByRole("row", { name: /Spring brunch/ })).toContainText("1:00 PM");
  await expect(page.getByRole("heading", { name: "All shifts" })).toHaveCount(0);
  // The API refuses it, asked with the person's own sign-in.
  const refused = await page.request.get("/api/schedule/all-shifts", { headers: { authorization } });
  expect(refused.status()).toBe(403);
  await context.close();
});

test("an Admin sees All shifts with the unfilled slot as Open; a shift opens the event's Staff section (AC2, AC4)", async ({ page }) => {
  await seedShifts();
  await page.goto("/#/staffing/schedule");
  const all = sectionOf(page, "All shifts");
  await expect(all).toBeVisible();
  await expect(all.getByRole("row", { name: /Fall gala.*Open.*Bartender/ })).toBeVisible();
  await expect(all.getByRole("row", { name: /Fall gala/ })).toHaveCount(2);
  await expect(all.getByRole("row", { name: /Spring brunch/ })).toHaveCount(1);
  await all.getByRole("row", { name: /Spring brunch/ }).getByRole("cell").nth(3).click();
  await expect(page).toHaveURL(new RegExp(`#/events/${brunch}\\?tab=staff$`));
});

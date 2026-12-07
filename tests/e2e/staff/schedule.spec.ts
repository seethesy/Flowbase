import { and, eq, inArray } from "drizzle-orm";
import type { Locator } from "@playwright/test";
import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { browserDb } from "../database";
import { choose } from "../dropdown";
import { startEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";

// Staffing › Schedule on the real Worker and database: My shifts (FLOW-410),
// the staffing sheet (FLOW-617), the week Grid (FLOW-618), time off (FLOW-619)
// and Publish (FLOW-620).
const staffUser = seedUsers.find((user) => user.role === "staff")!;
const kitchenStaff = seedUsers.find((user) => user.role === "kitchen_staff")!;
const gala = "c4100000-0000-4000-8000-0000000000f1";
const brunch = "c4100000-0000-4000-8000-0000000000f2";
const lunch = "c4100000-0000-4000-8000-0000000000f3";
const today = utcToBusinessTime(new Date()).date;
const on = (days: number, time: string) => businessTimeToUtc(addLocalDays(today, days), time);

const sectionOf = (page: Page, title: string) =>
  page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) }).last();
const rowOf = (page: Page, id: string) => page.locator(`tr[data-event-id="${id}"]`);

// A Grid role dragged onto a cell: one DataTransfer carries it from dragstart
// to the drop.
async function dragRole(page: Page, role: Locator, cell: Locator) {
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await role.dispatchEvent("dragstart", { dataTransfer: transfer });
  await cell.dispatchEvent("dragover", { dataTransfer: transfer });
  await cell.dispatchEvent("drop", { dataTransfer: transfer });
}

async function seedShifts() {
  await browserDb(async (db) => {
    await db.insert(s.events).values([
      { id: gala, title: "Fall gala", startsAt: on(3, "17:00"), arrivesAt: on(3, "15:30"), status: "closed" },
      { id: brunch, title: "Spring brunch", startsAt: on(10, "09:00"), status: "closed" },
      { id: lunch, title: "Winter lunch", startsAt: on(4, "12:00"), status: "closed" },
    ]);
    const [galaShift, brunchShift] = await db.insert(s.eventShifts).values([
      { eventId: gala, kind: "event_day", startsAt: on(3, "16:00"), endsAt: on(3, "23:00") },
      { eventId: brunch, kind: "event_day", startsAt: on(10, "08:30"), endsAt: on(10, "13:00") },
    ]).returning({ id: s.eventShifts.id });
    const told = (days: number, eventTitle: string, time: string) => ({ publishedAssigneeId: staffUser.id,
      publishedDetail: { date: addLocalDays(today, days), position: "Server", time, eventTitle } });
    await db.insert(s.eventStaffSlots).values([
      { shiftId: galaShift.id, position: "Server", department: "service", assigneeId: staffUser.id, ...told(3, "Fall gala", "4PM–11PM") },
      { shiftId: galaShift.id, position: "Bartender", department: "bar", assigneeId: null, sortOrder: 1 },
      { shiftId: brunchShift.id, position: "Server", department: "service", assigneeId: staffUser.id, ...told(10, "Spring brunch", "8:30AM–1PM") },
    ]);
  });
}

test("a staff member sees their published shifts and their availability, not the staffing sheet, and the API refuses it (FLOW-410 AC1, FLOW-617 AC9)", async ({ browser }) => {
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
  await expect(page.getByRole("heading", { name: "Staffing sheet" })).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "View" })).toHaveCount(0);
  const refused = await page.request.get("/api/schedule/sheet", { headers: { authorization } });
  expect(refused.status()).toBe(403);
  const write = await page.request.patch(`/api/schedule/sheet/events/${gala}`, { headers: { authorization }, data: { notes: "x" } });
  expect(write.status()).toBe(403);
  await context.close();
});

test("the Admin plans the crew on the staffing sheet: phases, a role with its default time, a person and notes persist (FLOW-617 AC1-AC4, AC8)", async ({ page }) => {
  await seedShifts();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/staffing/schedule");
  await expect(page.getByRole("heading", { name: "Staffing sheet" })).toBeVisible();
  const row = rowOf(page, lunch);
  await expect(row).toBeVisible();
  // Phases.
  await row.getByRole("button", { name: "+ Add phase" }).click();
  await row.getByLabel("Phase", { exact: true }).last().fill("7AM–10AM Early load-in");
  await row.getByLabel("Phase", { exact: true }).last().press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await row.getByRole("button", { name: "+ Add phase" }).click();
  await row.getByLabel("Phase", { exact: true }).last().fill("2PM–3PM Breakdown");
  await row.getByLabel("Phase", { exact: true }).last().press("Enter");
  await expect(row.getByLabel("Phase", { exact: true })).toHaveCount(2);
  // A role takes the phases' first and last times.
  await choose(row.getByLabel("+ Add role"), "Server");
  await expect(row.getByLabel("Time", { exact: true })).toHaveValue("7AM–3PM");
  // The person field keeps free text and links an exact name.
  await row.getByLabel("Person", { exact: true }).fill("Ian or John");
  await row.getByLabel("Person", { exact: true }).press("Enter");
  await expect(row.getByLabel("Person", { exact: true })).toHaveValue("Ian or John");
  await row.getByLabel("Person", { exact: true }).fill(staffUser.name);
  await row.getByLabel("Person", { exact: true }).press("Enter");
  await expect(row).toContainText("1 of 1 roles filled");
  await row.getByLabel("Notes", { exact: true }).fill("Bring the long tables");
  await row.getByLabel("Notes", { exact: true }).blur();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  // The same person on Fall gala at an overlapping time: no warning (AC8).
  const galaRow = rowOf(page, gala);
  await galaRow.getByLabel("Person", { exact: true }).nth(1).fill(staffUser.name);
  await galaRow.getByLabel("Person", { exact: true }).nth(1).press("Enter");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.reload();
  const again = rowOf(page, lunch);
  await expect(again.getByLabel("Phase", { exact: true })).toHaveCount(2);
  await expect(again.getByLabel("Time", { exact: true })).toHaveValue("7AM–3PM");
  await expect(again.getByLabel("Person", { exact: true })).toHaveValue(staffUser.name);
  await expect(again.getByLabel("Notes", { exact: true })).toHaveValue("Bring the long tables");
  // 1280×800 with the editor open: the toolbar and a row aren't crowded.
  await startEditing(page);
  await expect(page.getByRole("button", { name: "+ Add event" })).toBeVisible();
  await expectNoCrowding(page.locator(".sheet-toolbar").first());
  await expectNoCrowding(rowOf(page, lunch).locator(".sheet-role").first());
});

test("the Person filter shows one person's events and counts their shifts; All staff shows every event (FLOW-617 AC5)", async ({ page }) => {
  await seedShifts();
  await page.goto("/#/staffing/schedule");
  await expect(rowOf(page, lunch)).toBeVisible();
  await expect(page.getByTestId("sheet-count")).toHaveText("3 roles");
  await choose(page.getByLabel("Person filter"), staffUser.id);
  await expect(page.getByTestId("sheet-count")).toHaveText("2 shifts");
  await expect(rowOf(page, lunch)).toHaveCount(0);
  await expect(rowOf(page, gala).locator(".sheet-role.is-highlighted")).toHaveCount(1);
  await choose(page.getByLabel("Person filter"), "all");
  await expect(rowOf(page, lunch)).toBeVisible();
});

test("dragging over date cells selects rows; Delete rows asks, then moves the events to Deleted records (FLOW-617 AC6, AC7)", async ({ page }) => {
  await seedShifts();
  await page.goto("/#/staffing/schedule");
  // + Add event makes a booked event, named in place.
  await page.getByRole("button", { name: "+ Add event" }).click();
  const name = page.getByLabel("Event name").and(page.locator(":focus"));
  await name.fill("Prep day");
  await name.press("Enter");
  await expect.poll(async () => browserDb(async (db) =>
    db.select({ status: s.events.status }).from(s.events).where(eq(s.events.title, "Prep day")))).toEqual([{ status: "closed" }]);
  const dates = [gala, lunch, brunch].map((id) => rowOf(page, id).locator(".sheet-day"));
  await expect(page.getByRole("button", { name: "Delete rows" })).toBeDisabled();
  await dates[0].click();
  await expect(page.getByRole("button", { name: "Delete 1 row" })).toBeEnabled();
  await dates[0].hover();
  await page.mouse.down();
  await dates[1].hover();
  await dates[2].hover();
  await page.mouse.up();
  await page.getByRole("button", { name: "Delete 3 rows" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Fall gala");
  await expect(dialog).toContainText("Winter lunch");
  await expect(dialog).toContainText("Spring brunch");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(rowOf(page, gala)).toBeVisible();
  await page.getByRole("button", { name: "Delete 3 rows" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rowOf(page, gala)).toHaveCount(0);
  await expect(rowOf(page, brunch)).toHaveCount(0);
  const deleted = await browserDb(async (db) =>
    db.select().from(s.deletions).where(and(eq(s.deletions.entityType, "event"), inArray(s.deletions.entityId, [gala, lunch, brunch]))));
  expect(deleted).toHaveLength(3);
});

test("the Grid shows the week; a role is assigned by drag or by picking, and unassigned again (FLOW-618)", async ({ page }) => {
  await seedShifts();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/staffing/schedule");
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect(page.getByRole("heading", { name: "Week" })).toBeVisible();
  // Fall gala is three days out: this week or next.
  const open = page.locator('.grid-role.is-open', { hasText: "Fall gala" });
  await expect(page.getByTestId("grid-week")).toBeVisible();
  if (!(await open.count())) await page.getByRole("button", { name: "Next week" }).click();
  await expect(open).toBeVisible();
  const day = addLocalDays(today, 3);
  const cell = page.locator(`tr[data-person="${kitchenStaff.id}"] td[data-day="${day}"]`);
  await dragRole(page, open, cell);
  await expect(cell.locator(".grid-role", { hasText: "Bartender" })).toBeVisible();
  // The sheet and the event's Staff section show the same person.
  await page.getByRole("radio", { name: "List" }).click();
  await expect(rowOf(page, gala).getByLabel("Person", { exact: true }).nth(1)).toHaveValue(kitchenStaff.name);
  await page.getByRole("radio", { name: "Grid" }).click();
  if (!(await cell.count()) || !(await cell.isVisible())) await page.getByRole("button", { name: "Next week" }).click();
  // Unassign by dragging back to Open shifts.
  await dragRole(page, cell.locator(".grid-role", { hasText: "Bartender" }), page.locator(`tr[data-person="open"] td[data-day="${day}"]`));
  await expect(open).toBeVisible();
  // Click and pick, from the keyboard.
  await open.focus();
  await page.keyboard.press("Enter");
  await choose(page.getByRole("group", { name: "Assign role" }).getByLabel("Person", { exact: true }), staffUser.id);
  await expect(page.locator(`tr[data-person="${staffUser.id}"] td[data-day="${day}"] .grid-role`, { hasText: "Bartender" })).toBeVisible();
  // The position filter narrows the grid; the count follows it.
  await choose(page.getByLabel("Role filter"), "Bartender");
  await expect(page.locator(`tr[data-person="${staffUser.id}"] .grid-person-count`)).toHaveText("1 role");
  await expect(page.locator(".grid-role", { hasText: "Server" })).toHaveCount(0);
  await page.getByRole("button", { name: "This week" }).click();
  await startEditing(page);
  await expectNoCrowding(page.locator(".schedule-grid .sheet-toolbar"));
});

test("a staff member marks a day off and the Grid greys it; assigned roles wait for Publish (FLOW-619 AC1, FLOW-620 AC1)", async ({ page, browser }) => {
  await seedShifts();
  const day = addLocalDays(today, 3);
  const context = await browser.newContext();
  const staff = await context.newPage();
  await mockBrowserAuth(staff, { userId: kitchenStaff.id });
  await staff.goto("/#/staffing/schedule");
  const availability = sectionOf(staff, "My availability");
  await availability.getByLabel("Off from").fill(day);
  await availability.getByLabel("Off to").fill(day);
  await availability.getByRole("button", { name: "Mark unavailable" }).click();
  await expect(availability.locator(".time-off-list li")).toContainText("Unavailable");

  await page.goto("/#/staffing/schedule");
  await page.getByRole("radio", { name: "Grid" }).click();
  const cell = page.locator(`tr[data-person="${kitchenStaff.id}"] td[data-day="${day}"]`);
  await expect(page.getByTestId("grid-week")).toBeVisible();
  if (!(await cell.count())) await page.getByRole("button", { name: "Next week" }).click();
  await expect(cell).toHaveClass(/is-off/);
  // Assigning someone who is off is allowed, with no warning (AC4).
  await dragRole(page, page.locator(".grid-role.is-open", { hasText: "Fall gala" }), cell);
  await expect(cell.locator(".grid-role .schedule-pending")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish (1)" })).toBeEnabled();

  await staff.reload();
  await expect(sectionOf(staff, "My shifts").getByRole("row", { name: /Fall gala/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish (1)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Published. 1 person notified." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish (0)" })).toBeDisabled();
  await staff.reload();
  await expect(sectionOf(staff, "My shifts").getByRole("row", { name: /Fall gala/ })).toBeVisible();
  await context.close();
});

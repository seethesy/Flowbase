import { eq } from "drizzle-orm";
import { databaseTest, test, expect, mockBrowserAuth } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import * as s from "../../../worker/db/schema";
import { browserDb, seedRecords } from "../database";
import { fallGala, juniper } from "../fixtures";
import { choose } from "../dropdown";
import { expectNoCrowding } from "../no-crowding";
import { editEvent, eventBasics, eventHeader, saveEvent } from "../event-page";

// batch-roles-invites on the real Worker and database:
// - FLOW-688 AC1: a Part Time Staff person, whose role's Events level is Own
//   (its seeded level), is offered in the Salesperson picker and saved.
// - FLOW-689 AC1, AC2: Marketing, staffed on nothing, sees every event on
//   Events › Overview and opens it read-only, with no payments or clients.

const partTimer = seedUsers.find((user) => user.role === "part_time_staff")!;
const marketing = seedUsers.find((user) => user.role === "marketing")!;
const gala = () => ({ ...fallGala(), date: "2026-09-17", startTime: "17:00", endTime: "22:00" });

test("FLOW-688 AC1: a Part Time Staff person is offered as Salesperson and saved", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedRecords({ clients: [juniper()], events: [gala()] });
  await browserDb((db) => db.update(s.users).set({ name: "Robin Parks" }).where(eq(s.users.id, partTimer.id)));
  await page.goto(`/#/events/${gala().id}`);
  // FLOW-694: the page's one Edit; the salesperson is picked in the line under the name.
  await editEvent(page);
  const basics = eventBasics(page);
  await choose(basics.getByRole("combobox", { name: "Choose salesperson" }), { label: "Robin Parks" });
  await expectNoCrowding(basics);
  await saveEvent(page);
  await expect
    .poll(async () => (await browserDb((db) => db.select().from(s.events).where(eq(s.events.id, gala().id))))[0].assignedSalespersonId)
    .toBe(partTimer.id);
  await expect(eventBasics(page)).toContainText("Robin Parks");
});

databaseTest("FLOW-689 AC1, AC2: Marketing sees every event read-only, with no payments or clients", async ({ page }) => {
  // Marketing works none of these events.
  await seedRecords({ clients: [juniper()], events: [gala()] });
  await mockBrowserAuth(page, { userId: marketing.id });
  await page.goto("/#/events/overview?date=2026-09-17");
  await expect(page.getByRole("heading", { name: "Events calendar", level: 1 })).toBeVisible();
  const chip = page.locator('.fc-daygrid-day[data-date="2026-09-17"] .calendar-event');
  await expect(chip).toContainText("Fall gala");
  await chip.click();
  await expect(page).toHaveURL(new RegExp(`#/events/${gala().id}$`));
  const details = page.locator('[data-block-id="event-details"]').first();
  await expect(details).toBeVisible();
  // Read-only: no Edit (FLOW-694: the page's one Edit, in its header), and no payment amounts.
  await expect(eventHeader(page).getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Payments", exact: true })).toHaveCount(0);
  // No Clients, no Payment tab, no leads table (FLOW-689 AC2).
  await page.goto("/#/sales/network?view=venues");
  await expect(page.getByRole("heading", { name: "Venues", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Clients" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Payment", exact: true })).toHaveCount(0);
});

import { setTime } from "../time-input";
import { test, expect } from "../auth-fixture";
import * as s from "../../../worker/db/schema";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";

// The BEO's own page (FLOW-221), where time is credited to the BEO.
test("the hub links to the BEO page, which refuses another BEO's id", async ({
  page,
}) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  const [beo] = await browserDb((db) =>
    db.insert(s.beos).values({ eventId: fallGala().id }).returning(),
  );
  // FLOW-601: the event's BEO card is on its Operations page.
  await page.goto(`/#/events/${fallGala().id}/operations`);
  await page.getByRole("link", { name: "Open BEO page" }).click();
  await expect(page).toHaveURL(new RegExp(`/events/${fallGala().id}/beo/${beo.id}$`));
  await expect(
    page.getByRole("heading", { name: "Fall gala", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Banquet event order").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open BEO page" })).toHaveCount(0);

  await page.goto(
    `/#/events/${fallGala().id}/beo/b0000000-0000-4000-8000-0000000000ff`,
  );
  await expect(page.getByRole("alert")).toHaveText("BEO not found.");
});

// FLOW-361: the BEO page shows the team's sample layout in order, saves the
// Event summary's Components and Set Up / Breakdown times, and lists the
// event's trucks under Transportation.
test("the BEO page follows the team's layout and saves components and times (FLOW-361)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await browserDb(async (db) => {
    await db.insert(s.beos).values({ eventId: fallGala().id });
    const [truck] = await db.insert(s.trucks).values({ name: "Synthetic Truck 7" }).returning();
    await db.insert(s.truckAssignments).values({ truckId: truck.id, eventId: fallGala().id,
      departsAt: new Date("2026-11-14T18:00:00Z"), returnsAt: new Date("2026-11-15T05:00:00Z") });
  });
  // FLOW-601: the event's BEO card is on its Operations page.
  await page.goto(`/#/events/${fallGala().id}/operations`);
  await page.getByRole("link", { name: "Open BEO page" }).click();
  const parts = page.locator(".beo-section > h3");
  await expect(parts).toHaveText(["BEO", "Event summary", "Menu", "Drinks", "Staff", "Schedule", "Layout",
    "Setup/Decor list", "Inventory pull lists", "Photos of space", "Additional notes"]);
  const summary = page.locator('.beo-section[data-section="summary"]');
  await expect(summary).toContainText("Synthetic Truck 7");

  await page.getByRole("button", { name: "Edit summary times, setup details and notes" }).click();
  await page.getByLabel("Components").fill("food, drinks, staffing");
  await setTime(page, "Set up from", "15:00");
  await setTime(page, "Set up to", "17:00");
  await setTime(page, "Breakdown from", "23:00");
  await setTime(page, "Breakdown to", "23:59");
  await page.locator(".beo-edit").getByRole("button", { name: "Save", exact: true }).click();
  await expect(summary).toContainText("food, drinks, staffing");
  await expect(summary).toContainText("3:00 PM–5:00 PM");
  await expect(summary).toContainText("11:00 PM–11:59 PM");
  await page.reload();
  await expect(page.locator('.beo-section[data-section="summary"]')).toContainText("food, drinks, staffing");
});

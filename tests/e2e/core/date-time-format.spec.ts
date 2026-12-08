import { readFile } from "node:fs/promises";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { choose } from "../dropdown";
import { setTime, shownTime, timeGroup } from "../time-input";

// FLOW-433: every date reads "Nov 14, 2026". A time is saved as a real time
// and shown as "7:00 PM".
const card = (page: import("@playwright/test").Page, name: string) =>
  page.locator("section.panel", { has: page.getByRole("heading", { name, exact: true }) });

test("the event page, the events table and its CSV show Nov 14, 2026 (FLOW-433 AC1, AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  // FLOW-694: the date and time are in the line under the name.
  const basics = page.locator(".record-heading").getByRole("list", { name: "Event basics" });
  await expect(basics).toContainText("Sat, Nov 14, 2026");
  await expect(basics).toContainText("6:00 PM");
  await expect(basics).not.toContainText("2026-11-14");

  await page.goto("/#/events/overview?date=2026-11-14");
  const row = page.locator(".calendar-events-table").getByRole("row", { name: /Fall gala/ });
  await expect(row.locator(".date-time-cell__date")).toHaveText("Nov 14, 2026");
  await expect(row.locator(".date-time-cell__time")).toHaveText("6:00 PM");
  const download = page.waitForEvent("download");
  await page.locator(".calendar-events-table").getByRole("button", { name: "Export CSV" }).click();
  const csv = await readFile((await (await download).path())!, "utf8");
  expect(csv).toContain('"Nov 14, 2026, 6:00 PM"');
  expect(csv).not.toContain("2026-11-14");
});

// FLOW-691: a time is an hour box, a minute box and AM | PM (it replaced
// FLOW-434's one typed box). AC5: an event at 18:00 opens showing 6 : 00 PM.
test("the start time shows 6 : 00 PM, a missing part blocks Save, and 7 : 00 PM is saved and shown on the calendar (FLOW-691 AC3, AC5)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  // FLOW-601: the time note and the page-wide Edit are on Operations.
  await page.goto(`/#/events/${fallGala().id}/operations`);
  const heading = page.locator(".record-heading");
  await heading.getByRole("button", { name: "Edit", exact: true }).click();
  const details = card(page, "Event details");
  expect(await shownTime(details, "Start time")).toBe("6:00 PM");
  const minute = timeGroup(details, "Start time").getByRole("combobox", { name: "Start time minute", exact: true });

  // AC3: minute 75 is refused with the field's message, and Save is blocked.
  await minute.fill("75");
  await expect(details.getByRole("alert")).toHaveText("Use a minute from 00 to 59");
  await expect(minute).toHaveAttribute("aria-invalid", "true");
  await heading.getByRole("button", { name: "Save", exact: true }).click();
  await expect(heading.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(minute).toBeFocused();

  // A one-digit minute is padded.
  await minute.fill("5");
  await minute.blur();
  await expect(minute).toHaveValue("05");
  await setTime(details, "Start time", "19:00");
  await details.getByRole("textbox", { name: "Time note" }).fill("guests 6:30, band until 11");
  await heading.getByRole("button", { name: "Save", exact: true }).click();
  await expect(heading.getByRole("button", { name: "Edit", exact: true })).toBeVisible();

  await page.reload();
  await expect(card(page, "Event details")).toContainText("Nov 14, 2026, 7:00 PM · guests 6:30, band until 11");
  await page.goto("/#/events/overview?date=2026-11-14");
  const row = page.locator(".calendar-events-table").getByRole("row", { name: /Fall gala/ });
  await expect(row.locator(".date-time-cell__time")).toHaveText("7:00 PM");
});

// FLOW-453/691: the minute box suggests the business's interval (quarter hours
// by default); Admin settings › Defaults changes it for every time.
test("the minute box suggests 00, 15, 30 and 45, and Admin settings changes the interval (FLOW-453, FLOW-691)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  const suggestions = (box: import("@playwright/test").Locator) =>
    box.evaluate((input) => [...(input as HTMLInputElement).list!.options].map((option) => option.value));
  const minuteBox = async () => {
    await page.goto(`/#/events/${fallGala().id}/operations`);
    await page.locator(".record-heading").getByRole("button", { name: "Edit", exact: true }).click();
    return timeGroup(card(page, "Event details"), "Start time").getByRole("combobox", { name: "Start time minute", exact: true });
  };

  let minute = await minuteBox();
  await expect.poll(() => suggestions(minute)).toEqual(["00", "15", "30", "45"]);
  // Any other minute can still be typed.
  await minute.fill("10");
  await minute.blur();
  await expect(minute).toHaveValue("10");

  await page.goto("/#/settings");
  await choose(page.getByLabel("Time suggestions every"), { label: "30 min" });
  await page.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Defaults saved." })).toBeVisible();
  minute = await minuteBox();
  await expect.poll(() => suggestions(minute)).toEqual(["00", "30"]);
});

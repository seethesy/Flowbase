import { readFile } from "node:fs/promises";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { choose } from "../dropdown";

// FLOW-433: every date reads "Nov 14, 2026". FLOW-434: a time is typed into a
// text box, saved as a real time and shown as "7:00 PM".
const card = (page: import("@playwright/test").Page, name: string) =>
  page.locator("section.panel", { has: page.getByRole("heading", { name, exact: true }) });

test("the event page, the events table and its CSV show Nov 14, 2026 (FLOW-433 AC1, AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await expect(card(page, "Event details")).toContainText("Nov 14, 2026, 6:00 PM");
  await expect(card(page, "Event details")).not.toContainText("2026-11-14");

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

test("typing 7pm as the start time saves 7:00 PM, with a time note beside it, and the calendar shows it at 7 PM (FLOW-434 AC2, AC3, A1: C)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  // FLOW-601: the time note and the page-wide Edit are on Operations.
  await page.goto(`/#/events/${fallGala().id}/operations`);
  const heading = page.locator(".record-heading");
  await heading.getByRole("button", { name: "Edit", exact: true }).click();
  const start = card(page, "Event details").getByRole("combobox", { name: "Start time", exact: true });
  await expect(start).toHaveValue("6:00 PM");

  // AC3: text it can't read is refused with a message.
  await start.fill("after dinner");
  await expect(card(page, "Event details").getByRole("alert")).toHaveText("Use a time like 7:30 PM");
  await expect(start).toHaveAttribute("aria-invalid", "true");
  // Save is blocked until the time is fixed, and the box gets focus.
  await heading.getByRole("button", { name: "Save", exact: true }).click();
  await expect(heading.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(start).toBeFocused();

  // A bare 7 is 7 PM.
  await start.fill("7");
  await start.blur();
  await expect(start).toHaveValue("7:00 PM");
  await start.fill("7pm");
  await start.blur();
  await expect(start).toHaveValue("7:00 PM");
  await card(page, "Event details").getByRole("textbox", { name: "Time note" }).fill("guests 6:30, band until 11");
  await heading.getByRole("button", { name: "Save", exact: true }).click();
  await expect(heading.getByRole("button", { name: "Edit", exact: true })).toBeVisible();

  await page.reload();
  await expect(card(page, "Event details")).toContainText("Nov 14, 2026, 7:00 PM · guests 6:30, band until 11");
  await page.goto("/#/events/overview?date=2026-11-14");
  const row = page.locator(".calendar-events-table").getByRole("row", { name: /Fall gala/ });
  await expect(row.locator(".date-time-cell__time")).toHaveText("7:00 PM");
});

// FLOW-453: time boxes suggest times every 15 minutes; Admin settings ›
// Defaults changes the interval for every time box.
test("a time box suggests times every 15 minutes, and Admin settings changes the interval (FLOW-453 AC1–AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  const suggestions = (box: import("@playwright/test").Locator) =>
    box.evaluate((input) => [...(input as HTMLInputElement).list!.options].map((option) => option.value));
  const startBox = async () => {
    await page.goto(`/#/events/${fallGala().id}/operations`);
    await page.locator(".record-heading").getByRole("button", { name: "Edit", exact: true }).click();
    return card(page, "Event details").getByRole("combobox", { name: "Start time", exact: true });
  };

  let start = await startBox();
  await expect.poll(() => suggestions(start)).toHaveLength(96);
  expect(await suggestions(start)).toEqual(expect.arrayContaining(["7:00 PM", "7:15 PM", "7:30 PM"]));
  // AC1: picking a suggestion saves it. AC3: a time between them is kept as typed.
  await start.fill("7:15 PM");
  await start.blur();
  await expect(start).toHaveValue("7:15 PM");
  await start.fill("7:10 PM");
  await start.blur();
  await expect(start).toHaveValue("7:10 PM");

  // AC2: 30 minutes apart after an admin changes the setting.
  await page.goto("/#/settings");
  await choose(page.getByLabel("Time suggestions every"), { label: "30 min" });
  await page.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Defaults saved." })).toBeVisible();
  start = await startBox();
  await expect.poll(() => suggestions(start)).toHaveLength(48);
  expect(await suggestions(start)).not.toContain("7:15 PM");
});

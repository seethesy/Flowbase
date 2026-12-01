import { eq } from "drizzle-orm";
import { choose } from "../dropdown";
import { test, expect, databaseTest, mockBrowserAuth } from "../auth-fixture";
import { juniper, lead } from "../fixtures";
import { browserDb, seedLeads, seedRecords } from "../database";
import { seedUsers } from "../../../worker/db/seed";
import { events } from "../../../worker/db/schema";

// FLOW-336: New event on Events › Overview, with a lead (AC1) or without one
// (A1), and hidden from roles that can't create events (AC4).

test("New event with a chosen lead creates an event linked to the lead and opens it", async ({ page }) => {
  const picked = lead({ name: "Harbor reunion lead" });
  await seedLeads([picked]);
  await page.goto("/#/events/overview");
  await page.getByRole("button", { name: "New event" }).click();
  const drawer = page.getByRole("dialog", { name: "New event" });
  await drawer.getByRole("searchbox").fill("Harbor");
  await choose(drawer.getByRole("combobox", { name: "Lead" }), { label: "Harbor reunion lead" });
  await drawer.getByLabel("Event name *", { exact: true }).fill("Harbor reunion");
  await drawer.getByLabel("Date *", { exact: true }).fill("2027-05-08");
  await drawer.getByLabel("Start time *", { exact: true }).fill("18:00");
  await drawer.getByRole("button", { name: "Save event" }).click();

  await expect(page.getByRole("heading", { name: "Harbor reunion", level: 1 })).toBeVisible();
  const [row] = await browserDb((db) => db.select().from(events).where(eq(events.title, "Harbor reunion")));
  expect(row.leadId).toBe(picked.id);
});

test("New event without a lead continues to the event form and opens the event", async ({ page }) => {
  await seedRecords({ clients: [juniper()] });
  await page.goto("/#/events/overview");
  await page.getByRole("button", { name: "New event" }).click();
  await page.getByRole("dialog", { name: "New event" }).getByRole("button", { name: "Continue without a lead" }).click();

  const form = page.getByRole("dialog", { name: "New event" });
  await expect(form.getByText("Only title, date and start time are required.")).toBeVisible();
  await form.getByLabel("Title *", { exact: true }).fill("Walk-in luncheon");
  await form.getByLabel("Date *", { exact: true }).fill("2027-04-02");
  // A label that wraps a dropdown also holds its option text.
  await choose(form.getByLabel(/^Client(?! (name|type|email|phone)$)/), { label: juniper().name });
  await form.getByLabel("Start time *", { exact: true }).fill("12:00");
  await form.getByRole("button", { name: "Save event" }).click();

  await expect(page.getByRole("heading", { name: "Walk-in luncheon", level: 1 })).toBeVisible();
  const [row] = await browserDb((db) => db.select().from(events).where(eq(events.title, "Walk-in luncheon")));
  expect(row.leadId).toBeNull();
});

databaseTest("a role without events.write sees no New event button", async ({ page }) => {
  const staff = seedUsers.find((user) => user.role === "staff")!;
  await mockBrowserAuth(page, { userId: staff.id });
  await page.goto("/#/events/overview");
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "New event" })).toHaveCount(0);
});

// FLOW-370: the client is optional, and Create client makes one and picks it.
test("saves an event with no client, then attaches a client made from the form", async ({ page }) => {
  await page.goto("/#/events/overview");
  await page.getByRole("button", { name: "New event" }).click();
  await page.getByRole("dialog", { name: "New event" }).getByRole("button", { name: "Continue without a lead" }).click();
  const form = page.getByRole("dialog", { name: "New event" });
  await form.getByLabel("Title *", { exact: true }).fill("Open house");
  await form.getByLabel("Date *", { exact: true }).fill("2027-04-09");
  await form.getByLabel("Start time *", { exact: true }).fill("10:00");
  await form.getByRole("button", { name: "Save event" }).click();
  await expect(page.getByRole("heading", { name: "Open house", level: 1 })).toBeVisible();
  const [saved] = await browserDb((db) => db.select().from(events).where(eq(events.title, "Open house")));
  expect(saved.clientId).toBeNull();

  await page.goto("/#/events/overview");
  await page.getByRole("button", { name: "New event" }).click();
  await page.getByRole("dialog", { name: "New event" }).getByRole("button", { name: "Continue without a lead" }).click();
  await form.getByLabel("Title *", { exact: true }).fill("Garden brunch");
  await form.getByLabel("Date *", { exact: true }).fill("2027-04-10");
  await form.getByLabel("Start time *", { exact: true }).fill("11:00");
  await form.getByRole("button", { name: "Create client" }).click();
  await form.getByLabel("Client name").fill("Maple Synthetic Co.");
  await form.getByLabel("Client email").fill("maple@example.test");
  await form.getByRole("button", { name: "Add client" }).click();
  await expect(form.getByRole("button", { name: "Create client" })).toBeVisible();
  await form.getByRole("button", { name: "Save event" }).click();
  await expect(page.getByRole("heading", { name: "Garden brunch", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Maple Synthetic Co." }).first()).toBeVisible();
});

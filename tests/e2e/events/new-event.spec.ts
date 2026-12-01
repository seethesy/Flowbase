import { eq } from "drizzle-orm";
import { choose } from "../dropdown";
import { test, expect, databaseTest, mockBrowserAuth } from "../auth-fixture";
import { juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import { seedUsers } from "../../../worker/db/seed";
import { events } from "../../../worker/db/schema";

// FLOW-336: New event on Events › Overview, hidden from roles that can't create
// events (AC4). A lead and its event are one record (FLOW-375), so the drawer is
// the event form: there is no lead to pick.

test("New event opens the event form and then the new event", async ({ page }) => {
  await seedRecords({ clients: [juniper()] });
  await page.goto("/#/events/overview");
  await page.getByRole("button", { name: "New event" }).click();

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

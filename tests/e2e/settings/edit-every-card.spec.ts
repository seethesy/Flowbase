import { test, expect, signedInUser, type Page } from "../auth-fixture";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import * as s from "../../../worker/db/schema";
import { builtinCards, layoutTables } from "../../../shared/layout";
import { edit } from "./page-grid-helpers";

// FLOW-414 (A1: "all of them"): in live edit, every built-in card's pencil
// opens the card builder (AC2), and every layout-aware table with a source
// opens its Columns editor (AC1), on the real Worker and database.
const venueId = "d0000000-0000-4000-8000-000000000414";
const vendorId = "e0000000-0000-4000-8000-000000000414";
const taskId = "f0000000-0000-4000-8000-000000000414";

async function seedEverything() {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await browserDb(async (db) => {
    await db.insert(s.venues).values({ id: venueId, name: "The Glasshouse" });
    await db.insert(s.vendors).values({ id: vendorId, name: "Imperio", type: "food_distributor" });
    // Task tables show only with a task: one of mine, due in two days.
    const date = addLocalDays(utcToBusinessTime(new Date()).date, 2);
    await db.insert(s.tasks).values({ id: taskId, eventId: fallGala().id, title: "Build arch", dueAt: businessTimeToUtc(date, "09:00") });
    await db.insert(s.taskAssignees).values({ taskId, userId: signedInUser.id });
    // The SOP table shows only with a procedure.
    await db.insert(s.sops).values({ title: "Close the kitchen", category: "Kitchen", content: { type: "doc", content: [] } });
  });
}

// Each built-in card: the page it is on and its block's name.
const cardPages: Record<string, { path: () => string; name: string }> = {
  "dashboard.home/working-staff": { path: () => "/#/", name: "Working Staff" },
  "dashboard.home/my-leads": { path: () => "/#/", name: "My Leads" },
  "dashboard.home/upcoming-events": { path: () => "/#/", name: "Upcoming Events" },
  "dashboard.home/my-tasks": { path: () => "/#/", name: "My Tasks" },
  "dashboard.home/all-tasks": { path: () => "/#/", name: "All Tasks" },
  "vendors.detail/vendor-items": { path: () => `/#/vendors/${vendorId}`, name: "Items they supply" },
  "venues.detail/event-history": { path: () => `/#/venues/${venueId}`, name: "Event history" },
  "events.detail/tasks": { path: () => `/#/events/${fallGala().id}`, name: "Tasks" },
  "events.detail/proposal": { path: () => `/#/events/${fallGala().id}`, name: "Proposals" },
  "clients.detail/events": { path: () => `/#/clients/${juniper().id}`, name: "Events" },
};

// Each layout-aware table with a source: the page it is on.
const tablePages: Record<string, string> = {
  "leads.inbox.table": "/#/leads",
  "events.event-table": "/#/events/overview",
  "clients.client-list": "/#/sales/network",
  "venues.venue-list": "/#/sales/network?view=venues",
  "vendors.vendor-list": "/#/vendors",
  "staff.staff-directory": "/#/staff",
  "inventory-lists.inventory-list": "/#/inventory",
  "inventory-lists.ingredient-list": "/#/kitchen/ingredients",
  "inventory-lists.bar-list": "/#/inventory/bar",
  "tasks.dashboard.table": "/#/tasks",
  "tasks.all.table": "/#/tasks/all",
  "sops.library": "/#/sops",
  "recipes.recipe-list": "/#/recipes",
  "documents.library": "/#/documents",
};

test("the sweep covers every built-in card and every table with a source", () => {
  expect(Object.keys(cardPages).sort()).toEqual(Object.keys(builtinCards).sort());
  const sourced = Object.entries(layoutTables).filter(([, table]) => table.source).map(([key]) => key);
  expect(Object.keys(tablePages).sort()).toEqual(sourced.sort());
});

const opened = async (page: Page, path: string) => {
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  await edit(page);
};

for (const [key, { path, name }] of Object.entries(cardPages))
  test(`${key}: the pencil opens the card builder (FLOW-414 AC2)`, async ({ page, isMobile }) => {
    test.skip(isMobile, "Live edit is a desktop tool.");
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedEverything();
    await opened(page, path());
    await page.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
    const builder = page.getByRole("dialog", { name: "Card builder" });
    await expect(builder).toBeVisible();
    await expect(builder.getByRole("spinbutton", { name: "Row limit" })).toBeVisible();
    await builder.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(builder).toHaveCount(0);
  });

for (const [key, path] of Object.entries(tablePages))
  test(`${key}: Columns opens its editor (FLOW-414 AC1)`, async ({ page, isMobile }) => {
    test.skip(isMobile, "Live edit is a desktop tool.");
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedEverything();
    await opened(page, path);
    const columns = page.getByRole("button", { name: "Columns", exact: true }).first();
    await columns.click();
    const editor = page.getByRole("dialog", { name: "Columns" });
    await expect(editor).toBeVisible();
    await expect(editor.getByRole("checkbox").first()).toBeVisible();
    await columns.click();
    await expect(editor).toHaveCount(0);
  });

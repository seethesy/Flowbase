import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import * as schema from "../../../worker/db/schema";
import { createApp } from "../../../worker/app";
import type { RunWithDb } from "../../../worker/hono";
import type { Actor, Role } from "../../../shared/access";
import type { KitchenOverview } from "../../../shared/kitchen-overview";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";

// Kitchen › Overview (FLOW-293, FLOW-404) through the real API and database:
// which menu items show, their order, and Who, Progress and Notes.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL must point to the disposable CI Postgres service.");
const client = postgres(url, { max: 1 });
const db = drizzle(client, { schema });
const withDb: RunWithDb = (_env, run) => run(db);
const env = { ASSETS: { fetch } };

const people = {
  admin: "f2930000-0000-4000-8000-000000000001",
  lead: "f2930000-0000-4000-8000-000000000002",
  cook: "f2930000-0000-4000-8000-000000000003",
  chef: "f2930000-0000-4000-8000-000000000004",
  server: "f2930000-0000-4000-8000-000000000005",
  gone: "f2930000-0000-4000-8000-000000000006",
};
type Who = keyof typeof people;
const roles: Record<Who, Role> = {
  admin: "admin",
  lead: "kitchen_lead",
  cook: "kitchen_staff",
  chef: "staff",
  server: "staff",
  gone: "kitchen_staff",
};
const as = (who: Who) => {
  const actor: Actor = { userId: people[who], role: roles[who], employmentType: "full_time" };
  const app = createApp({ withDb, resolveActor: async () => actor });
  return async <T>(method: string, path: string, body?: unknown, status = 200) => {
    const response = await app.request(
      path,
      { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) },
      env,
    );
    expect(response.status, await response.clone().text()).toBe(status);
    return (await response.json()) as T;
  };
};
const admin = as("admin");

const tables = sql`truncate table kitchen_menu_lines, kitchen_menus, recipes, audit_log, events, users cascade`;
beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});
beforeEach(async () => {
  await db.execute(tables);
  await db.insert(schema.users).values(
    (Object.keys(people) as Who[]).map((who) => ({
      id: people[who],
      email: `${who}@kitchen.example`,
      name: who[0].toUpperCase() + who.slice(1),
      role: roles[who],
      mobile: "2025550100",
      status: who === "gone" ? ("deactivated" as const) : ("active" as const),
      // Who offers kitchen roles only (FLOW-404): a Kitchen position isn't enough.
      positions: who === "chef" ? ["Kitchen prep"] : who === "server" ? ["Server"] : [],
    })),
  );
});
afterAll(async () => {
  await db.execute(tables);
  await client.end();
});

const today = utcToBusinessTime(new Date()).date;
async function eventWithMenu(
  title: string,
  days: number,
  options: { status?: "negotiation" | "closed" | "pitching" | "lost"; start?: string; leaves?: string | null; archived?: boolean } = {},
) {
  const date = addLocalDays(today, days);
  const [event] = await db
    .insert(schema.events)
    .values({
      title,
      status: options.status ?? "closed",
      startsAt: businessTimeToUtc(date, options.start ?? "18:00"),
      guestCount: 60,
      archivedAt: options.archived ? new Date() : null,
    })
    .returning();
  const [menu] = await db
    .insert(schema.kitchenMenus)
    .values({ eventId: event.id, leavesKitchenAt: options.leaves ? businessTimeToUtc(date, options.leaves) : null })
    .returning();
  return { event, menu };
}
const dish = async (name: string, allergens: string[] = []) =>
  (await db.insert(schema.recipes).values({ name, category: "Mains", allergens }).returning())[0];

describe("FLOW-293: Kitchen › Overview", () => {
  it("lists every menu item of qualifying events in the next 14 days, one row each, in order (AC2)", async () => {
    const rib = await dish("Short rib", ["Milk"]);
    const salad = await dish("Beet salad");
    const late = await eventWithMenu("Late supper", 2, { start: "20:00" });
    const early = await eventWithMenu("Brunch", 2, { start: "10:00", leaves: "09:15" });
    const edge = await eventWithMenu("Edge of window", 14);
    const tooFar = await eventWithMenu("Too far", 15);
    const pitching = await eventWithMenu("Pitching", 1, { status: "pitching" });
    const lost = await eventWithMenu("Lost", 1, { status: "lost" });
    const archived = await eventWithMenu("Archived", 1, { archived: true });
    const pending = await eventWithMenu("Pending", 3, { status: "negotiation" });
    for (const { menu } of [late, edge, tooFar, pitching, lost, archived, pending])
      await db.insert(schema.kitchenMenuLines).values({ menuId: menu.id, recipeId: rib.id, course: "Mains", plannedQuantity: 60 });
    await db.insert(schema.kitchenMenuLines).values([
      { menuId: early.menu.id, recipeId: rib.id, course: "Mains", plannedQuantity: null, notes: "No pepper" },
      { menuId: early.menu.id, recipeId: salad.id, course: "Starters", plannedQuantity: 40 },
    ]);
    // A removed line never shows.
    await db.insert(schema.kitchenMenuLines).values({ menuId: late.menu.id, recipeId: salad.id, course: "Starters", archivedAt: new Date() });

    const overview = await admin<KitchenOverview>("GET", "/api/kitchen/overview");
    expect(overview.rows.map((row) => [row.eventTitle, row.menuItem])).toEqual([
      // One event's items by course.
      ["Brunch", "Short rib"],
      ["Brunch", "Beet salad"],
      ["Late supper", "Short rib"],
      ["Pending", "Short rib"],
      ["Edge of window", "Short rib"],
    ]);
    const brunchRib = overview.rows[0];
    expect(brunchRib).toMatchObject({
      date: addLocalDays(today, 2),
      // Food leaves the kitchen at 9:15; without that time, the event start.
      foodReadyTime: "09:15",
      guestCount: 60,
      course: "Mains",
      servingSize: null,
      specialRequests: "No pepper",
      allergies: ["Milk"],
      notes: "No pepper",
      assigneeIds: [],
      progress: "not_started",
    });
    expect(overview.rows[2].foodReadyTime).toBe("20:00");
    expect(overview.canEdit).toBe(true);
    // Active Kitchen Lead and Kitchen Staff users only (FLOW-404 AC2).
    expect(overview.staff.map((person) => person.name)).toEqual(["Cook", "Lead"]);
  });

  it("FLOW-404 AC2: saves several kitchen staff in Who, and keeps them", async () => {
    const rib = await dish("Short rib");
    const { menu } = await eventWithMenu("Gala", 4);
    const [line] = await db.insert(schema.kitchenMenuLines).values({ menuId: menu.id, recipeId: rib.id, course: "Mains" }).returning();

    // The Admin edits the kitchen menu of any event (the Kitchen Lead only of
    // events they are staffed on).
    expect(await admin("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [people.cook, people.lead] })).toEqual({
      lineId: line.id,
      assigneeIds: [people.cook, people.lead],
      progress: "not_started",
      notes: "",
    });
    const reloaded = await admin<KitchenOverview>("GET", "/api/kitchen/overview");
    expect([...reloaded.rows[0].assigneeIds].sort()).toEqual([people.cook, people.lead].sort());
    const [stored] = await db.select().from(schema.kitchenMenuLines).where(eq(schema.kitchenMenuLines.id, line.id));
    expect(stored).toMatchObject({ edited: false });

    // Not kitchen staff (a Kitchen position isn't enough), or no longer active.
    await admin("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [people.server] }, 400);
    await admin("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [people.chef] }, 400);
    await admin("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [people.gone] }, 400);
    // Taking one off, then clearing it.
    expect((await admin<{ assigneeIds: string[] }>("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [people.lead] })).assigneeIds).toEqual([people.lead]);
    await admin("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [] });
    expect((await admin<KitchenOverview>("GET", "/api/kitchen/overview")).rows[0].assigneeIds).toEqual([]);
    // Every change is audit-logged.
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, line.id));
    expect(audit).toHaveLength(3);
  });

  it("FLOW-404 AC3: Progress takes the three choices and Notes saves", async () => {
    const rib = await dish("Short rib");
    const { menu } = await eventWithMenu("Gala", 4);
    const [line] = await db.insert(schema.kitchenMenuLines).values({ menuId: menu.id, recipeId: rib.id, course: "Mains" }).returning();
    for (const progress of ["in_progress", "done", "not_started"] as const)
      expect((await admin<{ progress: string }>("PATCH", `/api/kitchen/lines/${line.id}`, { progress })).progress).toBe(progress);
    await admin("PATCH", `/api/kitchen/lines/${line.id}`, { progress: "started" }, 400);
    await admin("PATCH", `/api/kitchen/lines/${line.id}`, { notes: "  Plate at 6:15  " });
    const row = (await admin<KitchenOverview>("GET", "/api/kitchen/overview")).rows[0];
    expect(row).toMatchObject({ notes: "Plate at 6:15", specialRequests: "Plate at 6:15", progress: "not_started" });
    // The database refuses a progress it doesn't know.
    await expect(db.update(schema.kitchenMenuLines).set({ progress: "started" as never }).where(eq(schema.kitchenMenuLines.id, line.id))).rejects.toThrow();
  });

  it("FLOW-404 AC5: refuses writes to people who can't edit the kitchen menu", async () => {
    const rib = await dish("Short rib");
    const { menu } = await eventWithMenu("Gala", 4);
    const [line] = await db.insert(schema.kitchenMenuLines).values({ menuId: menu.id, recipeId: rib.id, course: "Mains" }).returning();
    await as("server")("PATCH", `/api/kitchen/lines/${line.id}`, { assigneeIds: [people.cook] }, 403);
    await as("server")("PATCH", `/api/kitchen/lines/${line.id}`, { progress: "done" }, 403);
    await as("server")("PATCH", `/api/kitchen/lines/${line.id}`, { notes: "x" }, 403);
  });

  it("FLOW-404 AC4: migration 0104 moved In charge into Who", async () => {
    const rib = await dish("Short rib");
    const { menu } = await eventWithMenu("Gala", 4);
    const [line] = await db.insert(schema.kitchenMenuLines).values({ menuId: menu.id, recipeId: rib.id, course: "Mains", inChargeStaffId: people.cook }).returning();
    // Re-run the migration's statement on a line that has In charge.
    const migration = (await import("node:fs")).readFileSync("drizzle/0104_flow_404_in_charge_to_who.sql", "utf8");
    await db.execute(sql.raw(migration));
    await db.execute(sql.raw(migration));
    expect((await admin<KitchenOverview>("GET", "/api/kitchen/overview")).rows[0].assigneeIds).toEqual([people.cook]);
    expect(await db.select().from(schema.kitchenMenuLineAssignees).where(eq(schema.kitchenMenuLineAssignees.lineId, line.id))).toHaveLength(1);
  });
});

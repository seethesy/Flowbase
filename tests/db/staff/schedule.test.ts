import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import postgres from "postgres";
import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import * as schema from "../../../worker/db/schema";
import { createApp } from "../../../worker/app";
import type { RunWithDb } from "../../../worker/hono";
import type { Actor, Role } from "../../../shared/access";
import type { ShiftRow } from "../../../shared/schedule";
import { addLocalDays, businessTimeToUtc, formatBusinessInstant, utcToBusinessTime } from "../../../shared/time";

// Staffing › Schedule (FLOW-410): My shifts and All shifts against Postgres,
// through the Worker's routes.
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL must point to the disposable CI Postgres service.");
const client = postgres(url, { max: 1 });
const db = drizzle(client, { schema });
const withDb: RunWithDb = (_env, run) => run(db);
const env = { ASSETS: { fetch } };

const people = {
  admin: "c4100000-0000-4000-8000-000000000001",
  manager: "c4100000-0000-4000-8000-000000000002",
  pat: "c4100000-0000-4000-8000-000000000003",
  lee: "c4100000-0000-4000-8000-000000000004",
};
const roleOf: Record<keyof typeof people, Role> = { admin: "admin", manager: "sales_manager", pat: "staff", lee: "part_time_staff" };
const as = (who: keyof typeof people) => {
  const actor: Actor = { userId: people[who], role: roleOf[who] };
  const app = createApp({ withDb, resolveActor: async () => actor });
  return async <T>(path: string, status = 200) => {
    const response = await app.request(path, {}, env);
    expect(response.status, await response.clone().text()).toBe(status);
    return (await response.json()) as T;
  };
};

const ids = {
  gala: "c4100000-0000-4000-8000-0000000000e1",
  brunch: "c4100000-0000-4000-8000-0000000000e2",
  old: "c4100000-0000-4000-8000-0000000000e3",
};
const today = utcToBusinessTime(new Date()).date;
const on = (days: number, time: string) => businessTimeToUtc(addLocalDays(today, days), time);

const tables = sql`truncate table event_staff_slots, event_shifts, events cascade`;
beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});
beforeEach(async () => {
  await db.execute(tables);
  await db.insert(schema.users).values(
    (Object.keys(people) as (keyof typeof people)[]).map((who, i) => ({
      id: people[who],
      email: `${who}@schedule.example`,
      name: who[0].toUpperCase() + who.slice(1),
      role: roleOf[who],
      mobile: `20255596${i}`,
      status: "active" as const,
    })),
  ).onConflictDoNothing({ target: schema.users.id });
  await db.insert(schema.events).values([
    { id: ids.gala, title: "Fall gala", startsAt: on(3, "17:00"), address: "1 Gala Way", arrivesAt: on(3, "15:30") },
    { id: ids.brunch, title: "Spring brunch", startsAt: on(10, "09:00") },
    { id: ids.old, title: "Old party", startsAt: on(-5, "18:00") },
  ]);
  const shifts = await db.insert(schema.eventShifts).values([
    { eventId: ids.gala, kind: "event_day", startsAt: on(3, "16:00"), endsAt: on(3, "23:00") },
    { eventId: ids.brunch, kind: "event_day", startsAt: on(10, "08:30"), endsAt: on(10, "13:00") },
    { eventId: ids.old, kind: "event_day", startsAt: on(-5, "17:00"), endsAt: on(-5, "22:00") },
  ]).returning({ id: schema.eventShifts.id, eventId: schema.eventShifts.eventId });
  const shiftOf = (event: string) => shifts.find((shift) => shift.eventId === event)!.id;
  await db.insert(schema.eventStaffSlots).values([
    { shiftId: shiftOf(ids.gala), position: "Server", department: "service", assigneeId: people.pat },
    { shiftId: shiftOf(ids.gala), position: "Bartender", department: "bar", assigneeId: null, sortOrder: 1 },
    { shiftId: shiftOf(ids.brunch), position: "Server", department: "service", assigneeId: people.pat },
    { shiftId: shiftOf(ids.old), position: "Server", department: "service", assigneeId: people.pat },
  ]);
});
afterAll(async () => {
  await db.execute(tables);
  await db.delete(schema.users).where(inArray(schema.users.id, Object.values(people)));
  await client.end();
});

it("My shifts lists the person's upcoming shifts with 12-hour times, and past ones on request (AC1)", async () => {
  const mine = await as("pat")<ShiftRow[]>("/api/schedule/my-shifts");
  expect(mine.map((shift) => shift.eventName)).toEqual(["Fall gala", "Spring brunch"]);
  const gala = mine[0];
  expect(gala).toMatchObject({ position: "Server", eventStatus: "inquiry", address: "1 Gala Way", date: addLocalDays(today, 3) });
  expect([formatBusinessInstant(gala.startsAt), formatBusinessInstant(gala.endsAt), formatBusinessInstant(gala.arrivesAt)])
    .toEqual(["4:00 PM", "11:00 PM", "3:30 PM"]);
  expect((await as("pat")<ShiftRow[]>("/api/schedule/my-shifts?past=1")).map((shift) => shift.eventName)).toEqual(["Old party"]);
  expect(await as("lee")<ShiftRow[]>("/api/schedule/my-shifts")).toEqual([]);
});

it("All shifts: Admin and Sales Manager see every slot in range, open ones too (AC2)", async () => {
  for (const who of ["admin", "manager"] as const) {
    const all = await as(who)<ShiftRow[]>("/api/schedule/all-shifts");
    expect(all.map((shift) => [shift.eventName, shift.position, shift.assigneeName])).toEqual([
      ["Fall gala", "Server", "Pat"],
      ["Fall gala", "Bartender", null],
      ["Spring brunch", "Server", "Pat"],
    ]);
  }
  const range = `from=${addLocalDays(today, -6)}&to=${addLocalDays(today, 4)}`;
  expect((await as("admin")<ShiftRow[]>(`/api/schedule/all-shifts?${range}`)).map((shift) => shift.eventName))
    .toEqual(["Old party", "Fall gala", "Fall gala"]);
  await as("admin")(`/api/schedule/all-shifts?from=${today}&to=${addLocalDays(today, -1)}`, 400);
  await as("admin")("/api/schedule/all-shifts?from=soon", 400);
});

it("All shifts is refused to Staff and Part Time Staff (AC3)", async () => {
  await as("pat")("/api/schedule/all-shifts", 403);
  await as("lee")("/api/schedule/all-shifts", 403);
});

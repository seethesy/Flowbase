import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { marketingTabsHiddenByDefault } from "../../../shared/nav-visibility";

type Sql = ReturnType<typeof postgres>;

// Upgrades a new database to just before the migration whose tag ends with
// `tagEnd`, runs `seed` there, then applies every later migration and returns
// each role's list.
async function upgradeFrom(tagEnd: string, seed: (client: Sql) => Promise<unknown>) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL must point to disposable CI Postgres.");
  const admin = postgres(url, { max: 1 });
  const database = `nav_upgrade_${crypto.randomUUID().replaceAll("-", "")}`;
  const folder = await mkdtemp(join(tmpdir(), "flowbase-nav-"));
  let client: Sql | undefined;
  let created = false;
  try {
    await admin.unsafe(`CREATE DATABASE "${database}"`);
    created = true;
    const upgradeUrl = new URL(url);
    upgradeUrl.pathname = `/${database}`;
    client = postgres(upgradeUrl.toString(), { max: 1 });
    const db = drizzle(client);
    const journal = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8"));
    const move = journal.entries.findIndex((entry: { tag: string }) => entry.tag.endsWith(tagEnd));
    expect(move).toBeGreaterThan(0);
    const before = journal.entries.slice(0, move);
    await mkdir(join(folder, "meta"));
    await writeFile(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries: before }));
    for (const entry of before) await copyFile(`drizzle/${entry.tag}.sql`, join(folder, `${entry.tag}.sql`));
    await migrate(db, { migrationsFolder: folder });
    await seed(client);
    await migrate(db, { migrationsFolder: "drizzle" });
    const rows = await client<{ role: string; hidden: string[] }[]>`select role, hidden from role_nav_hidden order by role`;
    return Object.fromEntries(rows.map((row) => [row.role, row.hidden]));
  } finally {
    await client?.end();
    if (created) await admin.unsafe(`DROP DATABASE "${database}"`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
}

// FLOW-328 AC4: Sales › Leads and Sales › Proposals moved to the new Leads
// heading, and each role keeps what the Admin hid (FLOW-284). Later moves
// (FLOW-339/342, FLOW-340) run in the same upgrade.
it("moves each role's hidden Sales tabs to the Leads heading", async () => {
  const hidden = await upgradeFrom("_flow_328_leads_heading_visibility", (client) => client`insert into role_nav_hidden (role, hidden) values
      ('salesperson', '["sales.proposals", "sales.sales-tracker"]'::jsonb),
      ('staff', '["reports", "sales"]'::jsonb),
      ('kitchen_lead', '["sales.leads", "sales.venues"]'::jsonb),
      ('technical', '["events.beos"]'::jsonb),
      ('sales_manager', '["reports.time-tracking", "reports.operational-reports"]'::jsonb),
      ('part_time_staff', '["reports.time-tracking", "sales.clients"]'::jsonb)`);
  // FLOW-752's Marketing keys (checked below) are left out here.
  const moved = Object.fromEntries(Object.entries(hidden)
    .map(([role, keys]) => [role, keys.filter((key) => !marketingTabsHiddenByDefault.includes(key))])
    .filter(([, keys]) => keys.length));
  expect(moved).toEqual({
    // FLOW-340: Clients and Venues became Network, the Sales tracker Analytics.
    kitchen_lead: ["leads.overview", "sales.network"],
    part_time_staff: ["sales.network"],
    sales_manager: ["sales.time-tracking"],
    salesperson: ["leads.proposals", "sales.analytics"],
    // The whole Sales heading was hidden, so the new Leads heading is too.
    staff: ["leads", "sales", "sales.time-tracking"],
    technical: ["leads.beos"],
  });
}, 30_000);

// FLOW-752: the Marketing tabs that hold only notes start hidden for every
// role, built-in or custom, with or without a list; nothing a role hid is lost.
it("hides the empty Marketing tabs for every role", async () => {
  const hidden = await upgradeFrom("_flow_752_marketing_tabs_hidden", async (client) => {
    await client`insert into roles (key, label, based_on) values ('event_host', 'Event host', 'staff')`;
    await client`insert into role_nav_hidden (role, hidden) values
      ('staff', '["leads", "marketing.seo"]'::jsonb),
      ('marketing', '["sales"]'::jsonb)`;
  });
  const marketing = [...marketingTabsHiddenByDefault].sort();
  expect(marketing).toEqual(["marketing.movies", "marketing.other-events", "marketing.seo", "marketing.socials", "marketing.website"]);
  expect(Object.keys(hidden).sort()).toEqual(["admin", "event_host", "kitchen_lead", "kitchen_staff", "marketing", "part_time_staff",
    "sales_manager", "salesperson", "staff", "technical"]);
  expect(hidden.staff).toEqual(["leads", ...marketing]);
  expect(hidden.marketing).toEqual([...marketing, "sales"]);
  for (const role of ["admin", "event_host", "kitchen_staff", "salesperson"]) expect(hidden[role], role).toEqual(marketing);
}, 30_000);

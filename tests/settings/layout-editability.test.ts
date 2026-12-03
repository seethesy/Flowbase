import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtinCards, layoutTables, recordPages, settingsFieldCards } from "../../shared/layout";
import { blockFixedReason, blockParts, fixedBlocks, fixedReasons, fixedReasonText, fixedTables } from "../../shared/layout-editability";
import manifest from "../../shared/generated/live-edit-keys.json";

// FLOW-392: every block on a page grid is editable in live edit (a built-in
// card, a field card, or layout-aware tables) or says why it isn't, and every
// DataTable on a routed page offers Columns or is listed with a reason.

type Manifest = Record<string, { blocks: string[]; fieldCards: string[] }>;
const pages = manifest.layout as Manifest;

// The blocks that are neither editable nor listed as fixed with a reason.
function unlistedBlocks(layout: Manifest): string[] {
  return Object.entries(layout).flatMap(([pageKey, page]) =>
    page.blocks
      .map((block) => `${pageKey}/${block}`)
      .filter((key) => {
        const block = key.slice(pageKey.length + 1);
        const parts = blockParts[key];
        const editable =
          key in builtinCards ||
          page.fieldCards.includes(block) ||
          Boolean(parts && (parts.tables ?? []).every((table) => table in layoutTables) &&
            (parts.fieldCards ?? []).every((card) => page.fieldCards.includes(card) || recordPages[pageKey]?.fieldCards.includes(card) || settingsFieldCards[pageKey]?.includes(card)));
        return !editable && !(key in fixedBlocks);
      }),
  );
}

// Every DataTable's layout key in src: its tableKey, else its copyKey; a
// dynamic key names its literal prefix. TaskTable passes its copyKey through.
function dataTableKeys(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith(".tsx")) files.push(path);
    }
  };
  walk("src");
  const keys = new Set<string>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/<(DataTable|TaskTable)\b([\s\S]*?)(?:\/>|>)/g)) {
      const props = match[2];
      const key = /tableKey="([^"]+)"/.exec(props)?.[1] ?? /copyKey="([^"]+)"/.exec(props)?.[1];
      const prefix = /(?:tableKey|copyKey)=\{`([^`$]+)\$\{/.exec(props)?.[1];
      if (key) keys.add(key);
      else if (prefix) for (const table of Object.keys(layoutTables).filter((name) => name.startsWith(prefix))) keys.add(table);
    }
  }
  return [...keys].sort();
}

describe("live-edit editability coverage (FLOW-392)", () => {
  it("registers every Settings form and record table as editable (FLOW-474/476)", () => {
    for (const [page, block, card] of [
      ["settings.company", "company", "company"], ["settings.company", "defaults", "defaults"],
      ["settings.company", "sms-settings", "sms-settings"], ["settings.staff", "invite", "invite"],
      ["settings.records", "ratio-defaults", "ratio-defaults"],
    ]) {
      expect(blockParts[`${page}/${block}`]?.fieldCards).toContain(card);
      expect(fixedBlocks[`${page}/${block}`]).toBeUndefined();
    }
    for (const [page, block, table] of [
      ["settings.staff", "staff-access", "settings.staff-access"],
      ["settings.records", "locations", "settings.locations"],
      ["settings.records", "categories", "settings.categories"],
      ["settings.records", "imports", "settings.import-log"],
      ["settings.history", "deleted-records", "settings.deleted-records"],
      ["settings.history", "history", "settings.settings-history"],
    ]) {
      expect(blockParts[`${page}/${block}`]?.tables).toContain(table);
      expect(layoutTables[table]?.source).toBeTruthy();
      expect(fixedBlocks[`${page}/${block}`]).toBeUndefined();
    }
    for (const [pageKey, page] of Object.entries(pages).filter(([key]) => key.startsWith("settings.")))
      for (const block of page.blocks)
        expect(Boolean(fixedBlocks[`${pageKey}/${block}`] || blockParts[`${pageKey}/${block}`]), `${pageKey}/${block}`).toBe(true);
  });
  it("lists every block on a page grid as editable or fixed with a reason (AC1, AC3)", () => {
    expect(unlistedBlocks(pages)).toEqual([]);
  });

  it("fails for a new block that is neither editable nor listed (AC4)", () => {
    expect(unlistedBlocks({ ...pages, "dashboard.home": { blocks: [...pages["dashboard.home"].blocks, "new-card"], fieldCards: [] } }))
      .toEqual(["dashboard.home/new-card"]);
  });

  it("keeps no stale or contradictory entries", () => {
    const known = new Set(Object.entries(pages).flatMap(([pageKey, page]) => page.blocks.map((block) => `${pageKey}/${block}`)));
    for (const key of [...Object.keys(fixedBlocks), ...Object.keys(blockParts)]) expect(known.has(key), key).toBe(true);
    for (const key of Object.keys(fixedBlocks)) {
      expect(key in builtinCards, key).toBe(false);
      expect(key in blockParts, key).toBe(false);
      expect(fixedReasons[fixedBlocks[key]], key).toBeTruthy();
    }
    for (const parts of Object.values(blockParts)) for (const table of parts.tables ?? []) expect(table in layoutTables, table).toBe(true);
  });

  it("gives every DataTable Columns in live edit, or a reason (AC2)", () => {
    const keys = dataTableKeys();
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((key) => !(key in layoutTables) && !(key in fixedTables))).toEqual([]);
  });

  it("makes the record-list cards on the dashboard, an event and a client editable (AC1, AC5)", () => {
    for (const key of ["dashboard.home/my-leads", "dashboard.home/my-tasks", "dashboard.home/all-tasks", "dashboard.home/upcoming-events",
      "dashboard.home/working-staff", "clients.detail/events", "events.detail/tasks", "events.detail/proposal"])
      expect(key in builtinCards, key).toBe(true);
    expect(blockParts["calendar.page/events"].tables).toEqual(["events.event-table"]);
    expect(blockParts["sales.overview/lead-table"].tables).toEqual(["leads.inbox.table"]);
  });

  it("says why a fixed block can't be changed (AC3)", () => {
    expect(blockFixedReason("clients.detail", "files")).toBe("files");
    expect(blockFixedReason("dashboard.home", "my-leads")).toBeNull();
    expect(fixedReasonText("files")).toBe("This card's content can't be changed here. It holds files, uploaded and managed on the record.");
  });
});

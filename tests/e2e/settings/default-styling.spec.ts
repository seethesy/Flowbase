import { test, expect, mockBrowserAuth, type Page } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { browserDb, seedLeads, seedRecords } from "../database";
import { invoices, proposals } from "../../../worker/db/schema";
import { baseInvoiceContent } from "../../../shared/document-template";
import { fallGala, juniper, lead } from "../fixtures";
import { expectNoCrowding } from "../no-crowding";
import { inspectorTab, saveAndExit, select, startEditing } from "../live-edit";
import { builtin, namedBlock, putLayout, row, rowsDoc, viewBlock } from "./page-grid-helpers";
import { reportBlocks, reportElements, reportTables, saveCodeLayout, sweepScreens } from "./default-styling-helpers";

// batch-default-styling (FLOW-594 to FLOW-599) on the real Worker and
// database: one default look across every page grid.

const desktop = { width: 1280, height: 800 };

async function blockAndCard(_page: Page, block: ReturnType<Page["locator"]>, card: ReturnType<Page["locator"]>) {
  const [outer, inner] = [await block.boundingBox(), await card.boundingBox()];
  return { block: outer!, card: inner! };
}

// FLOW-596: the Data table look.
const tableLook = { headerFill: "rgb(242, 247, 243)", headerPx: "11px", cellPx: "12px", divider: "1px solid rgb(238, 242, 236)" };

test.describe("every routed page (sweep)", () => {
  test("organizers fill their cells (FLOW-594 AC3), every organizer folds (FLOW-595 AC1), every table has one look (FLOW-596 AC1) and every element kind one look (FLOW-597 AC1)", async ({ page }) => {
    test.setTimeout(15 * 60_000);
    await page.setViewportSize(desktop);
    const record = lead({ name: "Sweep lead" });
    await seedLeads([record]);
    await seedRecords({ clients: [juniper()], events: [fallGala()] });
    // FLOW-597: every look seen per element kind (and its shared variant).
    const looks = new Map<string, Map<string, string>>();
    for (const path of [...sweepScreens, `/leads/${record.id}`, `/clients/${juniper().id}`, `/events/${fallGala().id}`]) {
      await saveCodeLayout(page, path);
      for (const element of await reportElements(page)) {
        const seen = looks.get(element.kind) ?? new Map<string, string>();
        if (!seen.has(element.look)) seen.set(element.look, `${path} ${element.where}`);
        looks.set(element.kind, seen);
      }
      for (const block of await reportBlocks(page)) {
        expect.soft(block.shortBy, `${path} ${block.id}: its card stops short of the cell`).toBeLessThanOrEqual(1);
        expect.soft(block.folds, `${path} ${block.id}: no fold control`).toBe(true);
      }
      for (const table of await reportTables(page)) {
        if (table.headerFill) expect.soft(table.headerFill, `${path} ${table.table}: header fill`).toBe(tableLook.headerFill);
        if (table.headerPx) expect.soft(table.headerPx, `${path} ${table.table}: header text`).toBe(tableLook.headerPx);
        if (table.cellPx) expect.soft(table.cellPx, `${path} ${table.table}: cell text`).toBe(tableLook.cellPx);
        if (table.divider) expect.soft(table.divider, `${path} ${table.table}: row divider`).toBe(tableLook.divider);
      }
    }
    for (const [kind, seen] of looks)
      expect.soft([...seen].map(([look, where]) => `${look} (first at ${where})`), `${kind}: more than one look`).toHaveLength(1);
    // The status bubble has its dot.
    for (const look of looks.get("status:bubble")?.keys() ?? []) expect.soft(look).toContain("dot=true");
  });
});

test.describe("FLOW-594: organizers fill their row", () => {
  test("on Tasks each card is as tall as its row, with the editor closed and open (AC1)", async ({ page }) => {
    await page.setViewportSize(desktop);
    await saveCodeLayout(page, "/tasks");
    const blocks = page.locator('.page-grid[data-page-layout="tasks.dashboard"] .page-grid-block');
    await expect(blocks.first()).toBeVisible();
    for (const block of await blocks.all()) {
      const sizes = await blockAndCard(page, block, block.locator("section.panel").first());
      expect(Math.abs(sizes.card.height - sizes.block.height), await block.getAttribute("data-block-id") ?? "").toBeLessThanOrEqual(1);
    }
    await startEditing(page);
    const frames = page.locator('[data-grid-key="page:tasks.dashboard"][data-block-id] .layout-block-body');
    await expect(frames.first()).toBeVisible();
    for (const body of await frames.all()) {
      // The editor's block body keeps a few px of padding around the card.
      const padding = await body.evaluate((element) => parseFloat(getComputedStyle(element).paddingTop) + parseFloat(getComputedStyle(element).paddingBottom));
      const sizes = await blockAndCard(page, body, body.locator("section.panel").first());
      expect(Math.abs(sizes.card.height - (sizes.block.height - padding))).toBeLessThanOrEqual(1);
    }
    await expectNoCrowding(page.locator('[data-grid-key="page:tasks.dashboard"][data-block-id]').first());
  });

  test("an empty table in a 360 px row is 360 px tall with its message centered (AC2)", async ({ page }) => {
    await page.setViewportSize(desktop);
    await page.goto("/#/venues");
    await expect(page.getByRole("heading", { name: "Venues" }).first()).toBeVisible();
    // 40% of the 900 px reference screen: a 360 px row.
    expect((await putLayout(page, "venues.list", rowsDoc([row([10000], 4000)], [builtin("list", 0, 0)]))).status).toBe(200);
    await page.reload();
    const block = viewBlock(page, "venues.list", "list");
    const empty = block.locator(".empty");
    await expect(empty).toBeVisible();
    const card = block.locator(".table-card");
    const [box, cardBox, emptyBox, icon, text] = await Promise.all([
      block.boundingBox(), card.boundingBox(), empty.boundingBox(), empty.locator("svg").boundingBox(), empty.locator("p").boundingBox(),
    ]);
    expect(Math.round(box!.height)).toBe(360);
    // The table's card reaches the bottom of the cell (the pager inside it at
    // its foot), and the message sits in the middle of the space it has.
    expect(Math.abs(cardBox!.y + cardBox!.height - (box!.y + box!.height))).toBeLessThanOrEqual(1);
    const above = icon!.y - emptyBox!.y;
    const below = emptyBox!.y + emptyBox!.height - (text!.y + text!.height);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(2);
  });
});

test.describe("FLOW-595: every organizer folds", () => {
  test.use({ openCards: false });

  test("a fold is kept across a reload, for that person only (AC2)", async ({ page, browser }) => {
    await page.setViewportSize(desktop);
    // A table under its filter row (the organizer folds as a whole) and a
    // card that folds itself (a Section).
    await saveCodeLayout(page, "/venues");
    await page.getByRole("button", { name: "Fold List" }).click();
    const block = viewBlock(page, "venues.list", "list");
    await expect(block).toHaveAttribute("data-folded", "true");
    // Folded: its title and a one-line summary.
    await expect(block.locator(".organizer-fold__title")).toHaveText("List");
    await expect(block.locator(".organizer-fold__summary")).toBeVisible();
    await saveCodeLayout(page, "/tasks");
    await page.getByRole("button", { name: "Fold My tasks" }).click();
    for (const [path, name] of [["/venues", "List"], ["/tasks", "My tasks"]] as const) {
      await page.goto(`/#${path}`);
      await expect(page.getByRole("button", { name: `Unfold ${name}` })).toHaveAttribute("aria-expanded", "false");
    }
    // Another person sees both open.
    const other = seedUsers.find((user) => user.role === "admin" && user.id !== seedUsers[0].id) ?? seedUsers[0];
    const context = await browser.newContext();
    const second = await context.newPage();
    await mockBrowserAuth(second, { userId: other.id });
    for (const [path, name] of [["/venues", "List"], ["/tasks", "My tasks"]] as const) {
      await second.goto(`/#${path}`);
      await expect(second.getByRole("button", { name: `Fold ${name}` })).toHaveAttribute("aria-expanded", "true");
    }
    await context.close();
  });

  test("an organizer the Admin set to start folded starts folded for someone who never touched it (AC3)", async ({ page }) => {
    await page.setViewportSize(desktop);
    for (const [path, key, name] of [["/venues", "venues.list", "List"], ["/tasks", "tasks.dashboard", "Managing"]] as const) {
      await saveCodeLayout(page, path);
      await startEditing(page);
      await select(page, namedBlock(page, key, name), name);
      const layout = await inspectorTab(page, "Layout");
      await layout.getByRole("group", { name: "Starts" }).getByRole("button", { name: "Collapsed", exact: true }).click();
      await saveAndExit(page);
      await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("flowbase.card-fold.")).forEach((k) => localStorage.removeItem(k)));
      await page.reload();
      await expect(page.getByRole("button", { name: `Unfold ${name}` })).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("the fold arrow doesn't crowd a card's head, with the editor open at 1280×800", async ({ page }) => {
    await page.setViewportSize(desktop);
    await saveCodeLayout(page, "/venues");
    await expectNoCrowding(viewBlock(page, "venues.list", "list"));
    await startEditing(page);
    await expect(page.locator('[data-grid-key="page:venues.list"][data-block-id="list"] .section-fold')).toBeVisible();
    await expectNoCrowding(page.locator('[data-grid-key="page:venues.list"][data-block-id="list"] .layout-block-body'));
  });
});

test.describe("FLOW-596: one table look", () => {
  test("the Sales tracker renders through DataTable, with sorting and the pager (AC2)", async ({ page }) => {
    await page.setViewportSize(desktop);
    await seedRecords({ clients: [juniper()], events: [fallGala()] });
    await browserDb(async (db) => {
      await db.insert(proposals).values({ id: "f0000000-0000-4000-8000-000000000001", eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal" });
    });
    await page.goto("/#/sales");
    const card = page.locator(".table-card").filter({ has: page.getByRole("columnheader", { name: "Client / record" }) });
    await expect(card.getByText("Gala proposal")).toBeVisible();
    await expect(card.locator(".pagination")).toBeVisible();
    // Sorting: Type, ascending then descending.
    const types = () => card.locator("tbody tr td:first-child").allInnerTexts();
    const type = card.getByRole("columnheader", { name: "Type", exact: true }).getByRole("button");
    await type.click();
    const ascending = await types();
    expect(ascending).toEqual([...ascending].sort());
    await type.click();
    expect(await types()).toEqual([...ascending].sort().reverse());
  });

  test("Invoices render through DataTable, with sorting and the pager, uncrowded with the editor open (AC2)", async ({ page }) => {
    await page.setViewportSize(desktop);
    const second = { ...fallGala(), id: "e0000000-0000-4000-8000-000000000002", title: "Winter gala", status: "finished" as const };
    await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), status: "finished" }, second] });
    await browserDb(async (db) => {
      for (const [n, total, eventId] of [["INV-1114", 100000, fallGala().id], ["INV-1115", 50000, second.id]] as const)
        await db.insert(invoices).values({
          id: `e5400000-0000-4000-8000-00000000000${n.endsWith("4") ? 1 : 2}`, eventId, number: n, amountTotal: total, balanceDue: total, method: "zelle",
          documentId: `e5400000-0000-4000-8000-00000000000${n.endsWith("4") ? 1 : 2}`,
          content: { lines: [{ id: "food", section: "Catering quote", description: "Garden salad", amountCents: total }], adjustments: [], paymentText: "Pay Example Catering" },
          template: baseInvoiceContent(), company: { name: "Example Catering", address: "100 Example Way", logo: null },
          eventTitle: "Fall gala", eventDate: "2026-11-14", clientName: "Juniper Example", recipient: "juniper@example.com",
        });
    });
    await page.goto("/#/sales/invoices");
    const card = page.locator(".table-card");
    await expect(card.getByRole("row").filter({ hasText: "INV-1114" })).toContainText("$1,000.00");
    await expect(card.locator(".pagination")).toBeVisible();
    // A number column sorts high to low first.
    await card.getByRole("columnheader", { name: "Total" }).getByRole("button").click();
    await expect(card.locator("tbody tr").first()).toContainText("INV-1114");
    await card.getByRole("columnheader", { name: "Total" }).getByRole("button").click();
    await expect(card.locator("tbody tr").first()).toContainText("INV-1115");
    await startEditing(page);
    await expect(page.getByRole("columnheader", { name: "Number" })).toBeVisible();
    await expectNoCrowding(page.locator(".table-card"));
  });

  test("the permission grid keeps its sticky first column and its checkboxes (AC3)", async ({ page }) => {
    await page.setViewportSize(desktop);
    await page.goto("/#/settings?view=staff");
    const grid = page.getByRole("table", { name: "Area permissions by role" });
    await expect(grid).toBeVisible();
    expect(await grid.locator("tbody tr").first().locator(":is(th, td)").first().evaluate((cell) => getComputedStyle(cell).position)).toBe("sticky");
    await expect(grid.locator("thead th").first()).toHaveCSS("background-color", tableLook.headerFill);
    await expect(grid.locator("thead th").first()).toHaveCSS("font-size", tableLook.headerPx);
  });
});

test.describe("FLOW-597: one look per element", () => {
  test("an event's status is the same bubble in its header, the Events table and the calendar (AC2), uncrowded with the editor open", async ({ page }) => {
    await page.setViewportSize(desktop);
    const event = { ...fallGala(), status: "negotiation" as const };
    await seedRecords({ clients: [juniper()], events: [event] });
    // The bubble's shape (corners, text, the dot) and its status's colors.
    const bubbleShape = (locator: ReturnType<Page["locator"]>) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        const dot = getComputedStyle(element, "::before");
        return [style.borderRadius, style.fontSize, style.fontWeight, style.paddingLeft, dot.content !== "none" && dot.width].join(" ");
      });
    const bubbleLook = async (locator: ReturnType<Page["locator"]>) =>
      `${await bubbleShape(locator)} ${await locator.evaluate((element) => `${getComputedStyle(element).backgroundColor} ${getComputedStyle(element).color}`)}`;
    await page.goto(`/#/events/${event.id}`);
    const header = page.locator(".record-heading-meta .status-pill").first();
    await expect(header).toContainText("Negotiation");
    const inHeader = await bubbleLook(header);
    const headerShape = await bubbleShape(header);
    expect(headerShape).toMatch(/ 6px$/);
    await startEditing(page);
    await expectNoCrowding(page.locator(".record-heading-meta"));
    // The Events table under the calendar, on the event's month.
    await page.goto(`/#/events/overview?date=${event.date}`);
    // It lists the calendar's status (FLOW-373), in the same bubble.
    const row = page.locator(".calendar-events-table").getByRole("row").filter({ hasText: event.title }).first();
    const inTable = row.locator(".status-pill").first();
    await expect(inTable).toBeVisible();
    expect(await bubbleShape(inTable)).toBe(headerShape);
    // The calendar's event panel (a row of its table opens it, FLOW-373).
    await expect(page.locator(".calendar-event").filter({ hasText: event.title }).first()).toBeVisible();
    await row.click();
    const inCalendar = page.getByRole("dialog").locator(".status-pill").first();
    await expect(inCalendar).toContainText("Negotiation");
    expect(await bubbleLook(inCalendar)).toBe(inHeader);
  });
});

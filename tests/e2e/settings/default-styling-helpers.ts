import { expect, type Page } from "@playwright/test";
import { cancelEditing, inspectorTab, saveAndExit, saveChanges, startEditing } from "../live-edit";
import { pressFrame } from "./page-grid-helpers";

// batch-default-styling (FLOW-594 to FLOW-599): the routed pages the sweeps
// visit, and saving each page's code layout so it draws on its page grid, as
// pages with a saved layout do (a page with none renders its code as is).
// Not /settings/collector or /reports/operations: their SMS outbox endpoint has
// no shared response contract yet (as in page-grid-every-screen.spec.ts).
export const sweepScreens = [
  "/", "/leads", "/leads/dashboard", "/leads/contracts", "/leads/payment", "/clients", "/contracts", "/proposals", "/sales",
  "/sales/reports", "/sales/overview", "/sales/time-tracking", "/marketing/overview", "/documents/overview", "/reports/overview",
  "/sales/past-events", "/sales/network", "/sales/analytics", "/marketing/socials", "/marketing/seo",
  "/inventory", "/inventory/order", "/inventory/orders", "/purchasing", "/inventory/low-stock", "/kitchen/orders",
  "/approvals", "/kitchen/ingredients", "/inventory/bar", "/inventory/master", "/inventory/counts",
  "/recipes", "/kitchen/overview", "/kitchen/menus", "/events", "/events/overview", "/calendar",
  "/beos", "/day-of", "/production", "/venues", "/vendors", "/staff", "/staffing/schedule", "/staffing/payroll",
  "/documents", "/profile", "/tasks", "/tasks/all", "/tasks/templates", "/sops",
  "/reports", "/settings", "/settings?view=staff", "/settings?view=records", "/settings/usage",
];

// Saves the page's layout as the code lays it out: one change (Show on phones
// off for the first block, which matters only below 900 px) so Save is on.
export async function saveCodeLayout(page: Page, path: string) {
  await page.goto(`/#${path}`);
  await startEditing(page);
  const block = page.locator(".page-grid-editing > .page-grid-frame > .grid-line > [data-block-id]").first();
  await block.waitFor({ timeout: 10_000 }).catch(() => {});
  if (await block.count()) {
    await pressFrame(block);
    const toggle = (await inspectorTab(page, "Layout")).getByRole("checkbox", { name: "Show on phones" });
    if (await toggle.count()) await toggle.click();
  }
  if (await saveChanges(page).isEnabled()) await saveAndExit(page);
  else await cancelEditing(page);
  await page.reload();
  await expect(page.locator(".page-grid").first(), path).toBeVisible();
  // Lists and cards load after the grid.
  await page.waitForLoadState("networkidle");
  // A few record-page cards (an event's proposal and staffing) keep loading
  // against the test Worker; they are measured as they are.
  await expect(page.locator(".page-grid .loading-indicator--shown")).toHaveCount(0, { timeout: 5_000 }).catch(() => {});
}

// What the sweeps measure on a page, in view mode.
export type BlockReport = {
  id: string;
  // How far the lowest edge of the block's card surfaces (anything that paints
  // a background, border or shadow across the block's width, form controls
  // and table cells aside) and its content stops above the block's bottom
  // edge, px.
  shortBy: number;
  // Whether the block has a fold control.
  folds: boolean;
  // Descendants that reach past the block's right edge, by class.
  overflow: string[];
};

export async function reportBlocks(page: Page): Promise<BlockReport[]> {
  return page.evaluate(() => {
    const rect = (element: Element) => element.getBoundingClientRect();
    const paints = (element: Element) => {
      const style = getComputedStyle(element);
      return style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.borderTopWidth !== "0px" || style.boxShadow !== "none";
    };
    return [...document.querySelectorAll<HTMLElement>(".page-grid .page-grid-block")]
      .filter((block) => !block.dataset.folded && rect(block).height > 0)
      .map((block) => {
        const box = rect(block);
        const surfaces = [block, ...block.querySelectorAll("*")].filter(
          (element) =>
            !element.closest("table, input, select, textarea, button, .fb-select, .search-input") &&
            rect(element).width >= box.width - 2 &&
            rect(element).height > 0 &&
            paints(element),
        );
        // Content under a card (a hint line) is the organizer too: what counts
        // is the lowest of the card surfaces and the content, with its margin.
        const content = [...block.querySelectorAll("*")].filter((element) => {
          const style = getComputedStyle(element);
          return rect(element).height > 1 && style.position !== "absolute" && style.position !== "fixed" && style.visibility !== "hidden" && !element.closest("table, .sr-only");
        });
        const bottoms = [
          ...surfaces.map((element) => rect(element).bottom),
          ...content.map((element) => rect(element).bottom + Math.max(0, parseFloat(getComputedStyle(element).marginBottom) || 0)),
        ];
        const lowest = bottoms.length ? Math.max(...bottoms) : box.bottom;
        const overflow = [...block.querySelectorAll("*")]
          // Wide tables scroll inside their own scroller; what overflows is
          // what pokes out of the card itself.
          .filter((element) => !element.closest(".table-scroll, .layout-card-scroll, .fc") && rect(element).width > 0 && rect(element).right > box.right + 1)
          .map((element) => `${element.tagName.toLowerCase()}.${[...element.classList].join(".")}`);
        return {
          id: block.dataset.blockId ?? "",
          shortBy: Math.round(box.bottom - lowest),
          folds: Boolean(block.querySelector(".section-fold[aria-expanded]")),
          overflow,
        };
      });
  });
}

// FLOW-596: each table's look on the page: its header fill and text size, its
// cell text size and the line under a row. FullCalendar's own grid and tables
// inside documents (rich text, the proposal editor) aren't app tables.
export type TableLook = { table: string; headerFill: string; headerPx: string; cellPx: string; divider: string };
export async function reportTables(page: Page): Promise<TableLook[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLTableElement>("main table")]
      .filter((table) => !table.closest(".fc, .tiptap, .doc-page, .rich-field-content, .rich-view-table, .print-page, .document-preview") && table.getBoundingClientRect().width > 0)
      .map((table) => {
        const th = table.querySelector("thead th") ?? table.querySelector("th");
        const rows = [...table.querySelectorAll("tbody tr")];
        const td = rows.length > 1 ? rows[0].querySelector("td") : null;
        const style = (element: Element | null) => (element ? getComputedStyle(element) : null);
        return {
          table: `${table.getAttribute("aria-label") ?? ""}.${[...table.classList].join(".")}|${table.parentElement?.className ?? ""}`,
          headerFill: th && !th.closest(".sr-only") ? style(th)!.backgroundColor : "",
          headerPx: th && !th.closest(".sr-only") ? style(th)!.fontSize : "",
          cellPx: td ? style(td)!.fontSize : "",
          divider: td ? `${style(td)!.borderBottomWidth} ${style(td)!.borderBottomStyle} ${style(td)!.borderBottomColor}` : "",
        };
      }),
  );
}

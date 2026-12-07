import { eq } from "drizzle-orm";
import { choose } from "../dropdown";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import { proposals, proposalVersions } from "../../../worker/db/schema";
import { DOCX_TYPE } from "../../../shared/proposals";
import { syntheticProposalTemplate } from "../../fixtures/proposals/synthetic-proposal-template";
import { answerDialog } from "../dialog";

// FLOW-419: a proposal's own page with a PDF view and toolbar; FLOW-420: its
// Edit fields with synced event details and priced lines that total
// themselves; FLOW-418: moving to Closing asks only for a payment method. As
// the seeded Admin. E2E has no file storage: the signed storage link is
// answered here.

const gala = { proposal: "f0000000-0000-4000-8000-000000000419", v1: "a0000000-0000-4000-8000-000000004191" };
const template = Buffer.from(syntheticProposalTemplate());

async function seedProposal(stage: "negotiation" | "lost" = "negotiation") {
  await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), guestCount: 120 }] });
  await browserDb(async (db) => {
    await db.insert(proposals).values({ id: gala.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal", stage,
      ...(stage === "lost" && { lostReason: "Went elsewhere" }) });
    await db.insert(proposalVersions).values({ id: gala.v1, proposalId: gala.proposal, number: 1, status: "ready", completedAt: new Date(),
      docx: { key: "proposal/gala/v1/proposal.docx", fileName: "Gala.docx", contentType: DOCX_TYPE, size: template.length } });
    await db.update(proposals).set({ currentVersionId: gala.v1 }).where(eq(proposals.id, gala.proposal));
  });
}

test("a proposal opens on its own page with the PDF and its toolbar; old links land there (FLOW-419)", async ({ page }) => {
  // Laying the .docx out and drawing its pages takes longer than a usual step.
  test.setTimeout(120_000);
  await seedProposal();
  await page.route(/\.r2\.cloudflarestorage\.com\/.*proposal\/gala\/v1\/proposal\.docx/, (route) =>
    route.fulfill({ body: template, contentType: DOCX_TYPE, headers: { "Access-Control-Allow-Origin": "*" } }));
  // AC1: an old drawer link lands on the page.
  await page.goto(`/#/events/${fallGala().id}?proposal=${gala.proposal}`);
  await expect(page).toHaveURL(new RegExp(`#/proposals/${gala.proposal}$`));
  const main = page.locator("#main-content");
  await expect(main.getByRole("heading", { name: "Gala proposal", level: 1 })).toBeVisible();
  // AC2: every page of the version (a .docx-only one) as a PDF.
  await expect(main.locator("canvas.proposal-pdf-page").first()).toBeVisible({ timeout: 60_000 });
  const pdfWidth = await main.locator("canvas.proposal-pdf-page").first().evaluate((canvas) => canvas.getBoundingClientRect().width);
  const areaWidth = await main.locator(".proposal-pdf-pages").evaluate((area) => area.clientWidth);
  expect(pdfWidth).toBeGreaterThan(areaWidth * 0.9);
  // AC3: Open (icon only), Edit, Upload New Version and Download on the left, Delete on the right.
  const toolbar = page.getByRole("toolbar", { name: "Proposal actions" });
  await expect(toolbar.getByRole("link", { name: "Open the PDF in a new tab" })).toHaveAttribute("target", "_blank");
  await expect(toolbar.getByRole("link", { name: "Open the PDF in a new tab" })).toHaveAttribute("href", /^blob:/);
  for (const name of ["Edit", "Upload New Version", "Download"])
    await expect(toolbar.locator(".proposal-toolbar__start").getByRole("button", { name, exact: true })).toBeVisible();
  await expect(toolbar.locator(".proposal-toolbar__end").getByRole("button", { name: "Delete Gala proposal" })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), toolbar.getByRole("button", { name: "Download", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("Fall gala - Proposal v1.pdf");
  // The versions list, review and history are on the page too.
  await expect(main.getByRole("list", { name: "Versions" })).toContainText("Version 1 (current)");
  await expect(main.getByRole("list", { name: "Stage history" })).toBeAttached();

  // AC1: the event's Proposals card opens the page.
  await page.goto(`/#/events/${fallGala().id}`);
  await page.getByRole("listitem", { name: "Gala proposal" }).getByRole("button", { name: "Gala proposal", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/proposals/${gala.proposal}$`));

  // AC5: Delete removes it and leaves the page.
  await page.getByRole("button", { name: "Delete Gala proposal" }).click();
  await page.getByRole("button", { name: "Delete proposal" }).click();
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}$`));
  await expect(page.locator(".proposal-row", { hasText: "Gala proposal" })).toHaveCount(0);
});

test("Edit shows synced event details and priced lines whose totals update as typed (FLOW-420 AC1, AC2)", async ({ page }) => {
  await seedProposal();
  await page.goto(`/#/proposals/${gala.proposal}`);
  const main = page.locator("#main-content");
  await page.getByRole("toolbar", { name: "Proposal actions" }).getByRole("button", { name: "Edit", exact: true }).click();
  // AC1: the event's details, as they are on the event.
  const details = main.getByRole("region", { name: "Event details" });
  await expect(details.getByLabel("Guests")).toHaveValue("120");
  await expect(details.getByLabel("Event name")).toHaveValue("Fall gala");
  // AC2: 3 × $25.00 and 1 × $100.00.
  const lines = main.getByRole("region", { name: "Line items" });
  await lines.getByRole("button", { name: "Add line" }).click();
  await lines.getByLabel("Name for line 1").fill("Short rib");
  await lines.getByLabel("Quantity for Short rib").fill("3");
  await lines.getByLabel("Unit price for Short rib").fill("25.00");
  await lines.getByRole("button", { name: "Add line" }).click();
  await lines.getByLabel("Name for line 2").fill("Chef station");
  await expect(lines.getByText("No price (counts as $0)")).toBeVisible();
  await lines.getByLabel("Unit price for Chef station").fill("100");
  await expect(lines.getByLabel("Total for Short rib")).toHaveText("$75.00");
  await expect(lines.getByLabel("Total for Chef station")).toHaveText("$100.00");
  await expect(lines.getByLabel("Subtotal")).toHaveText("$175.00");
  await expect(lines.getByLabel("Total", { exact: true })).toHaveText("$175.00");
  // Q2 B: a percentage row on the subtotal.
  await lines.getByRole("button", { name: "Add percentage (tax, fee)" }).click();
  await lines.getByLabel("Name for percentage row 1").fill("Sales tax");
  await lines.getByLabel("Percent for Sales tax").fill("10");
  await expect(lines.getByLabel("Amount for Sales tax")).toHaveText("$17.50");
  await expect(lines.getByLabel("Total", { exact: true })).toHaveText("$192.50");
  // Cancel goes back to the PDF view without saving.
  await page.getByRole("toolbar", { name: "Proposal actions" }).getByRole("button", { name: "Cancel" }).click();
  await answerDialog(page, "Discard");
  await expect(main.getByRole("region", { name: "Line items" })).toHaveCount(0);
  await expect(main.getByLabel("Proposal PDF")).toBeVisible();
});

test("a stage that takes no versions refuses Upload New Version with the existing message (FLOW-419)", async ({ page }) => {
  await seedProposal("lost");
  await page.goto(`/#/proposals/${gala.proposal}`);
  await page.getByRole("toolbar", { name: "Proposal actions" }).getByRole("button", { name: "Upload New Version" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "A Lost proposal takes no new versions." })).toBeVisible();
});

test("moving the event to Closing asks only for a payment method, shown on the event and pre-selected for a payment (FLOW-418)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), status: "negotiation" }] });
  await page.goto(`/#/events/${fallGala().id}`);
  const status = page.locator(".record-heading").getByRole("combobox", { name: "Event status" });
  const chooseClosing = async () => {
    await status.click();
    await page.getByRole("listbox").last().getByRole("option", { name: "Closing", exact: true }).click();
  };
  // Cancel leaves the status.
  await chooseClosing();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Move to Closing?");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(status).toHaveAttribute("data-value", "negotiation");
  // Confirm with a method.
  await chooseClosing();
  await choose(confirm.getByLabel("Payment method"), { label: "Zelle" });
  await confirm.getByRole("button", { name: "Confirm" }).click();
  await expect(status).toHaveAttribute("data-value", "closing");
  // FLOW-601: the payment method is among the full event facts on Operations.
  await page.goto(`/#/events/${fallGala().id}/operations`);
  await expect(page.locator("#main-content [data-hub-section=\"details\"] .info-grid").first()).toContainText("Zelle");
  await page.goto(`/#/events/${fallGala().id}`);
  // AC4: recording a payment pre-selects it.
  await page.getByRole("button", { name: "Record payment" }).first().click();
  await expect(page.getByRole("dialog").getByLabel("Method")).toHaveAttribute("data-value", "zelle");
});

// FLOW-450 (Q1 D): while the proposal's PDF is slow, the page shows the top bar
// and "Loading proposal…" in the PDF view until its pages are drawn (AC1, AC3).
test("shows the loading indicator until the proposal's PDF is drawn (FLOW-450)", async ({ page }) => {
  test.setTimeout(120_000);
  await seedProposal();
  let release: () => void = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route(/\.r2\.cloudflarestorage\.com\/.*proposal\/gala\/v1\/proposal\.docx/, async (route) => {
    await held;
    await route.fulfill({ body: template, contentType: DOCX_TYPE, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await page.goto(`/#/proposals/${gala.proposal}`);
  const view = page.getByLabel("Proposal PDF");
  const status = view.getByRole("status", { name: "Loading records" });
  await expect(status).toHaveText("Loading proposal…");
  await expect(status.locator(".loading-spinner")).toBeVisible();
  await expect(view).toHaveAttribute("aria-busy", "true");
  await expect(page.locator("[data-loading-bar]")).toBeVisible();
  release();
  await expect(view.locator("canvas.proposal-pdf-page").first()).toBeVisible({ timeout: 60_000 });
  await expect(status).toHaveCount(0);
  await expect(view).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("[data-loading-bar]")).toHaveCount(0);
});

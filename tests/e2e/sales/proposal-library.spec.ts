import { eq } from "drizzle-orm";
import { choose } from "../dropdown";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import { approvalRequests, contracts, proposals, proposalVersions } from "../../../worker/db/schema";
import { DOCX_TYPE, PDF_TYPE } from "../../../shared/proposals";

// The Proposals library (FLOW-276) as the seeded Admin on the real Worker and
// database: one file per event, labels, views, links, rename, search and filter,
// and the Sales tracker's home under Sales › Analytics (FLOW-340).

const gala = { proposal: "f0000000-0000-4000-8000-000000000276", v1: "a0000000-0000-4000-8000-000000002761", v2: "a0000000-0000-4000-8000-000000002762" };
const brunch = { event: "e0000000-0000-4000-8000-000000000276", proposal: "f0000000-0000-4000-8000-000000000277", v1: "a0000000-0000-4000-8000-000000002771" };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const stored = (key: string, fileName: string, contentType = DOCX_TYPE) => ({ key, fileName, contentType, size: 10 });

async function seedLibrary() {
  await seedRecords({ clients: [juniper()], events: [fallGala(), { ...fallGala(), id: brunch.event, title: "Spring brunch", date: "2027-03-14" }] });
  await browserDb(async (db) => {
    await db.insert(proposals).values([
      { id: gala.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal", stage: "closed" },
      { id: brunch.proposal, eventId: brunch.event, clientId: juniper().id, title: "Brunch proposal" },
    ]);
    await db.insert(proposalVersions).values([
      { id: gala.v1, proposalId: gala.proposal, number: 1, status: "ready", completedAt: daysAgo(3), docx: stored("proposal/gala/v1/proposal.docx", "Gala v1.docx") },
      { id: gala.v2, proposalId: gala.proposal, number: 2, status: "ready", completedAt: daysAgo(2),
        docx: stored("proposal/gala/v2/proposal.docx", "Gala v2.docx"), pdf: stored("proposal/gala/v2/proposal.pdf", "Gala v2.pdf", PDF_TYPE) },
      { id: brunch.v1, proposalId: brunch.proposal, number: 1, status: "ready", completedAt: daysAgo(100), docx: stored("proposal/brunch/v1/proposal.docx", "Brunch.docx") },
    ]);
    await db.update(proposals).set({ currentVersionId: gala.v2 }).where(eq(proposals.id, gala.proposal));
    await db.update(proposals).set({ currentVersionId: brunch.v1 }).where(eq(proposals.id, brunch.proposal));
    await db.insert(approvalRequests).values({ subjectType: "proposal_version", subjectId: gala.v2, summary: "Gala", approverRole: "admin", status: "approved" });
    // Final: the client signed the contract for the gala's latest version.
    await db.insert(contracts).values({ eventId: fallGala().id, proposalId: gala.proposal, versionId: gala.v2,
      signedAt: daysAgo(1), clientSigner: "Client", salespersonSigner: "Salesperson" });
  });
}

test("lists one file per event with labels, links, search and the upload-date filter", async ({ page }) => {
  await seedLibrary();
  await page.goto("/#/proposals");
  await expect(page.getByRole("heading", { name: "Proposals", exact: true })).toBeVisible();
  const table = page.getByRole("table", { name: "Proposal files" });
  await expect(table.getByRole("row")).toHaveCount(3);
  const galaRow = table.getByRole("row", { name: /Gala proposal/ });
  const brunchRow = table.getByRole("row", { name: /Brunch proposal/ });
  // AC2: labels for the shown version only.
  await expect(galaRow.getByText("Approved", { exact: true })).toBeVisible();
  await expect(galaRow.getByText("Final", { exact: true })).toBeVisible();
  await expect(brunchRow.getByText("Approved", { exact: true })).toHaveCount(0);
  await expect(brunchRow.getByText("Final", { exact: true })).toHaveCount(0);
  // AC1: the event shows as a link carrying its name, with no other details.
  await expect(galaRow.getByRole("link", { name: "Fall gala" })).toHaveAttribute("href", `#/events/${fallGala().id}?proposal=${gala.proposal}`);
  await expect(table).not.toContainText("2026-11-14");
  // AC4: the latest version's .docx and its PDF.
  await expect(galaRow.getByRole("link", { name: "Download Gala proposal (DOCX)" })).toHaveAttribute("href", /proposal\/gala\/v2\/proposal\.docx/);
  await expect(galaRow.getByRole("link", { name: "Download Gala proposal (DOCX)" })).toHaveAttribute("download", "Gala v2.docx");
  await expect(galaRow.getByRole("link", { name: "Open Gala proposal (PDF)" })).toHaveAttribute("href", /proposal\/gala\/v2\/proposal\.pdf/);
  await expect(brunchRow.getByRole("link", { name: /\(PDF\)/ })).toHaveCount(0);
  // AC6: search by name, then the upload-date filter.
  await page.getByPlaceholder("Search files…").fill("brunch");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(brunchRow).toBeVisible();
  await page.getByPlaceholder("Search files…").fill("");
  await choose(page.getByLabel("Uploaded"), { label: "Last 90 days" });
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(galaRow).toBeVisible();
  await choose(page.getByLabel("Uploaded"), { label: "Last 7 days" });
  await expect(galaRow).toBeVisible();
});

test("names can't be edited in the library; they change on the event page", async ({ page }) => {
  await seedLibrary();
  await page.goto("/#/proposals");
  const table = page.getByRole("table", { name: "Proposal files" });
  await expect(table.getByRole("row", { name: /Gala proposal/ })).toBeVisible();
  await expect(table.locator(".table-edit-trigger")).toHaveCount(0);
  await expect(table.getByRole("textbox")).toHaveCount(0);
  await browserDb(async (db) => { await db.update(proposals).set({ title: "Gala proposal final" }).where(eq(proposals.id, gala.proposal)); });
  await page.reload();
  await expect(table.getByRole("row", { name: /Gala proposal final/ })).toBeVisible();
});

test("switches between list and grid views and remembers the choice", async ({ page }) => {
  await seedLibrary();
  await page.goto("/#/proposals");
  await expect(page.getByRole("table", { name: "Proposal files" })).toBeVisible();
  await page.getByRole("button", { name: "Grid" }).click();
  const grid = page.getByRole("list", { name: "Proposal files" });
  await expect(grid.getByRole("listitem")).toHaveCount(2);
  await expect(grid.getByRole("listitem").filter({ hasText: "Gala proposal" }).getByText("Final", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Grid" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("list", { name: "Proposal files" })).toBeVisible();
  await page.getByRole("button", { name: "List" }).click();
  await page.reload();
  await expect(page.getByRole("table", { name: "Proposal files" })).toBeVisible();
});

test("the Sales tracker and its reports are Sales › Analytics", async ({ page }) => {
  await seedLibrary();
  // Proposals sit under Leads since FLOW-328; the tracker stays under Sales, on
  // the Analytics tab with the reports (FLOW-340).
  await page.goto("/#/sales/overview");
  await page.getByRole("navigation", { name: "Sales pages" }).getByRole("link", { name: "Analytics" }).click();
  await expect(page).toHaveURL(/#\/sales\/analytics$/);
  await expect(page.getByRole("heading", { name: "Sales tracker", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Sales tracker" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Sales reports" }).click();
  await expect(page).toHaveURL(/#\/sales\/analytics\?view=reports$/);
  await expect(page.getByRole("heading", { name: "Sales reports", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "← Sales tracker" }).click();
  await expect(page).toHaveURL(/#\/sales\/analytics$/);
  await page.getByRole("link", { name: "Sales reports" }).click();
  await expect(page.getByRole("heading", { name: "Sales reports", exact: true })).toBeVisible();
  // The old addresses open the tab on the matching view (AC5).
  await page.goto("/#/sales");
  await expect(page).toHaveURL(/#\/sales\/analytics$/);
  await page.goto("/#/sales/reports");
  await expect(page).toHaveURL(/#\/sales\/analytics\?view=reports$/);
  await expect(page.getByRole("heading", { name: "Sales reports", exact: true })).toBeVisible();
});

// FLOW-360: every proposal shows, including a second one on the same event and
// one with no file uploaded yet.
test("lists every proposal, including one with no file yet", async ({ page }) => {
  await seedLibrary();
  const draft = "f0000000-0000-4000-8000-000000000360";
  await browserDb(async (db) => {
    await db.insert(proposals).values({ id: draft, eventId: fallGala().id, clientId: juniper().id, title: "Gala draft proposal" });
  });
  await page.goto("/#/proposals");
  const table = page.getByRole("table", { name: "Proposal files" });
  await expect(table.getByRole("row")).toHaveCount(4);
  const row = table.getByRole("row", { name: /Gala draft proposal/ });
  await expect(row).toContainText("No file yet");
  await expect(row.getByRole("link", { name: /\(DOCX\)/ })).toHaveCount(0);
  await expect(row.getByRole("link", { name: "Fall gala" })).toHaveAttribute("href", `#/events/${fallGala().id}?proposal=${draft}`);
  await expect(table.getByRole("row", { name: /Gala proposal/ }).first()).toBeVisible();
});

// FLOW-377: an event with two proposals warns on each of its rows and in a count
// at the top; a generated draft with details missing is tagged "Unfinished".
test("warns about an event with two proposals and tags an unfinished generated draft", async ({ page }) => {
  await seedLibrary();
  const second = { proposal: "f0000000-0000-4000-8000-000000000377", v1: "a0000000-0000-4000-8000-000000003771" };
  await browserDb(async (db) => {
    await db.insert(proposals).values({ id: second.proposal, eventId: brunch.event, clientId: juniper().id, title: "Brunch second proposal" });
    await db.insert(proposalVersions).values({ id: second.v1, proposalId: second.proposal, number: 1, status: "ready", completedAt: daysAgo(1),
      docx: stored("proposal/brunch2/v1/proposal.docx", "Brunch-second-draft.docx"),
      draft: { values: { clientName: "Olivia", date: "March 14, 2027" }, unfilled: ["Menu option"] } });
    await db.update(proposals).set({ currentVersionId: second.v1 }).where(eq(proposals.id, second.proposal));
  });
  await page.goto("/#/proposals");
  const table = page.getByRole("table", { name: "Proposal files" });
  await expect(table.getByRole("row")).toHaveCount(4);
  // FLOW-376 AC4: with no template uploaded, the Admin is asked for one.
  await expect(page.locator(".proposal-template-missing")).toContainText("No proposal template yet");
  await expect(page.locator(".proposal-template-missing").getByRole("link", { name: "Upload one in Documents › Templates" }))
    .toHaveAttribute("href", "#/documents/templates");
  // AC1: both brunch rows warn; the gala's single proposal doesn't.
  await expect(page.locator(".proposal-duplicate-count")).toHaveText("1 event has more than one proposal.");
  for (const name of [/Brunch proposal/, /Brunch second proposal/]) {
    const warning = table.getByRole("row", { name }).getByRole("link", { name: "This event has 2 proposals, it should only have one" });
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute("href", new RegExp(`#/events/${brunch.event}\\?proposal=`));
  }
  await expect(table.getByRole("row", { name: /Gala proposal/ }).locator(".proposal-file-duplicate")).toHaveCount(0);
  // AC2: the generated draft is tagged Unfinished in grey; uploaded files aren't.
  const draft = table.getByRole("row", { name: /Brunch second proposal/ });
  await expect(draft.getByText("Unfinished", { exact: true })).toHaveCSS("background-color", "rgb(231, 231, 234)");
  await expect(table.getByRole("row", { name: /Gala proposal/ }).getByText("Unfinished", { exact: true })).toHaveCount(0);
  // FLOW-376 AC3: the event page shows the same grey tag on the proposal.
  await page.goto(`/#/events/${brunch.event}`);
  await expect(page.locator(".proposal-row", { hasText: "Brunch second proposal" }).getByText("Unfinished", { exact: true })).toBeVisible();
  await page.goto("/#/proposals");
  // The list/grid toggle keeps both.
  await page.getByRole("button", { name: "Grid" }).click();
  await expect(page.locator(".proposal-file-card", { hasText: "Brunch second proposal" }).getByText("Unfinished", { exact: true })).toBeVisible();
});

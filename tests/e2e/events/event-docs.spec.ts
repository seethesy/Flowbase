import { eq } from "drizzle-orm";
import { databaseTest, expect, mockBrowserAuth, test } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";
import { DOCX_TYPE, PDF_TYPE } from "../../../shared/proposals";

// FLOW-396: Documents lives in Event details as a field box. FLOW-447: its
// Proposal, Contract, Payment and BEO are buttons, white when there is a
// document and greyed out when there isn't.
const labels: Record<string, string> = { proposal: "Active proposal", contract: "Contract", payment: "Payment", beo: "BEO" };
const button = (page: import("@playwright/test").Page, type: string) => page.getByRole("option", { name: new RegExp(`^${labels[type]}`) });
const openDocs = (page: import("@playwright/test").Page) => page.getByRole("combobox", { name: "Documents", exact: true }).click();
const ids = {
  proposal: "f0000000-0000-4000-8000-000000000379",
  version: "a0000000-0000-4000-8000-000000003791",
  older: "f0000000-0000-4000-8000-000000000447",
  contractFile: "c0000000-0000-4000-8000-000000000447",
};

async function seedDocuments({ contract = false } = {}) {
  return browserDb(async (db) => {
    // Two proposals: the older one is not Active (FLOW-447 AC4).
    await db.insert(s.proposals).values({ id: ids.older, eventId: fallGala().id, clientId: juniper().id, title: "Older proposal",
      active: false, createdAt: new Date("2026-08-01T12:00:00Z") });
    await db.insert(s.proposals).values({ id: ids.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal", active: true });
    await db.insert(s.proposalVersions).values({ id: ids.version, proposalId: ids.proposal, number: 1, status: "ready", completedAt: new Date(),
      docx: { key: "proposal/gala/v1/proposal.docx", fileName: "Gala.docx", contentType: DOCX_TYPE, size: 10 },
      pdf: { key: "proposal/gala/v1/proposal.pdf", fileName: "Gala.pdf", contentType: PDF_TYPE, size: 10 } });
    await db.update(s.proposals).set({ currentVersionId: ids.version }).where(eq(s.proposals.id, ids.proposal));
    const [beo] = await db.insert(s.beos).values({ eventId: fallGala().id }).returning();
    if (contract) {
      await db.insert(s.paymentScheduleItems).values({ eventId: fallGala().id, kind: "deposit", label: "Deposit", amountCents: 50_000, dueDate: "2026-10-01" });
      await db.insert(s.attachments).values({ id: ids.contractFile, documentId: ids.contractFile, recordType: "event", recordId: fallGala().id,
        fileName: "Signed contract.pdf", displayName: "Signed contract", docType: "contract", status: "ready",
        variants: [{ name: "original", key: "contracts/gala/signed.pdf", contentType: PDF_TYPE, size: 10 }] });
      await db.insert(s.contracts).values({ eventId: fallGala().id, proposalId: ids.proposal, versionId: ids.version,
        signedAt: new Date("2026-09-01T16:00:00Z"), clientSigner: "Sample Client", salespersonSigner: "Sample Seller",
        attachmentId: ids.contractFile });
    }
    return beo;
  });
}

test("an event with no documents shows four grey buttons in Event details", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await openDocs(page);
  for (const type of Object.keys(labels)) {
    await expect(button(page, type)).toHaveAttribute("aria-disabled", "true");
    await expect(button(page, type)).toContainText("None yet");
  }
});

test("Proposal and BEO are white, Contract and Payment grey; a grey button does nothing (FLOW-447 AC1, AC3, AC4)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedDocuments();
  await page.goto(`/#/events/${fallGala().id}`);
  await openDocs(page);
  await expect(button(page, "beo")).not.toHaveAttribute("aria-disabled", "true");
  await expect(button(page, "contract")).toHaveAttribute("aria-disabled", "true");
  await expect(button(page, "contract")).toContainText("None yet");
  await expect(button(page, "payment")).toHaveAttribute("aria-disabled", "true");

  // AC3: a grey button stays put (force: Playwright won't click an
  // aria-disabled element on its own).
  await button(page, "contract").click({ force: true });
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}$`));

  // AC4: Proposal opens the Active proposal's page, not the older one.
  await button(page, "proposal").click();
  await expect(page).toHaveURL(new RegExp(`#/proposals/${ids.proposal}$`));
});

test("Contract opens the signed contract in the document view, with no download (FLOW-447 AC2)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedDocuments({ contract: true });
  await page.goto(`/#/events/${fallGala().id}`);
  await openDocs(page);
  let downloaded = false;
  page.on("download", () => { downloaded = true; });
  await button(page, "contract").click();
  await expect(page).toHaveURL(new RegExp(`#/documents/${ids.contractFile}$`));
  await expect(page.getByText("Signed contract").first()).toBeVisible();
  expect(downloaded).toBe(false);
});

databaseTest("a viewer who can't see payments doesn't get a Payment button", async ({ page }) => {
  // The event's production lead opens the event but not its financials.
  const lead = seedUsers.find((user) => user.role === "kitchen_lead")!;
  await mockBrowserAuth(page, { userId: lead.id });
  await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), productionLeadId: lead.id }] });
  await seedDocuments({ contract: true });
  await page.goto(`/#/events/${fallGala().id}`);
  await openDocs(page);
  await expect(button(page, "beo")).toBeVisible();
  await expect(button(page, "payment")).toHaveCount(0);
});


test("FLOW-601: Payment opens a folded Payments card even when Cards hid it", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await seedDocuments({ contract: true });
  await browserDb((db) => db.insert(s.eventCardChoices).values({ eventId: fallGala().id, cardId: "payments", shown: false }));
  await page.goto(`/#/events/${fallGala().id}`);
  await expect(page.locator('[data-block-id="payments"]')).toHaveCount(0);
  await openDocs(page);
  await button(page, "payment").click();
  await expect(page.locator('[data-block-id="payments"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Fold Payments", exact: true })).toBeVisible();
});

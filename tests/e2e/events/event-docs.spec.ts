import { eq } from "drizzle-orm";
import { databaseTest, expect, mockBrowserAuth, test } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";
import { DOCX_TYPE, PDF_TYPE } from "../../../shared/proposals";

// FLOW-379: the Event Details "Docs" card, four links side by side, each opening
// this event's own document; one with nothing to open is muted.
const docs = (page: import("@playwright/test").Page) => page.locator("section.event-docs");
const ids = { proposal: "f0000000-0000-4000-8000-000000000379", version: "a0000000-0000-4000-8000-000000003791" };

async function seedDocuments() {
  return browserDb(async (db) => {
    await db.insert(s.proposals).values({ id: ids.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal" });
    await db.insert(s.proposalVersions).values({ id: ids.version, proposalId: ids.proposal, number: 1, status: "ready", completedAt: new Date(),
      docx: { key: "proposal/gala/v1/proposal.docx", fileName: "Gala.docx", contentType: DOCX_TYPE, size: 10 },
      pdf: { key: "proposal/gala/v1/proposal.pdf", fileName: "Gala.pdf", contentType: PDF_TYPE, size: 10 } });
    await db.update(s.proposals).set({ currentVersionId: ids.version }).where(eq(s.proposals.id, ids.proposal));
    await db.insert(s.paymentScheduleItems).values({ eventId: fallGala().id, kind: "deposit", label: "Deposit", amountCents: 50_000, dueDate: "2026-10-01" });
    const [beo] = await db.insert(s.beos).values({ eventId: fallGala().id }).returning();
    return beo;
  });
}

test("an event with no documents shows four muted links (AC1–AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const card = docs(page);
  await expect(card.getByRole("heading", { name: "Docs" })).toBeVisible();
  // It sits above the hub's cards, as one short row.
  await expect(page.locator("section.event-docs, [data-hub-section]").first()).toHaveClass(/event-docs/);
  await expect(card.locator(".event-doc-link")).toHaveText(["Proposal", "Contract", "Payment", "BEO"]);
  await expect(card.locator(".event-doc-link--muted")).toHaveCount(4);
  await expect(card.getByRole("link")).toHaveCount(0);
});

test("each link opens this event's document; a contract without a file stays muted (AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  const beo = await seedDocuments();
  await page.goto(`/#/events/${fallGala().id}`);
  const card = docs(page);
  await expect(card.getByRole("link", { name: "Proposal" })).toHaveAttribute("href", /proposal\/gala\/v1\/proposal\.pdf/);
  await expect(card.getByRole("link", { name: "Payment" })).toHaveAttribute("href", `#/events/${fallGala().id}?tab=payments`);
  await expect(card.getByRole("link", { name: "BEO" })).toHaveAttribute("href", `#/events/${fallGala().id}/beo/${beo.id}`);
  await expect(card.locator('[data-doc="contract"]')).toHaveClass(/event-doc-link--muted/);
  await card.getByRole("link", { name: "BEO" }).click();
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}/beo/${beo.id}$`));
});

databaseTest("a viewer who can't see payments gets no working Payment link (AC4)", async ({ page }) => {
  // The event's production lead opens the event but not its financials.
  const lead = seedUsers.find((user) => user.role === "kitchen_lead")!;
  await mockBrowserAuth(page, { userId: lead.id });
  await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), productionLeadId: lead.id }] });
  await seedDocuments();
  await page.goto(`/#/events/${fallGala().id}`);
  const card = docs(page);
  await expect(card.locator(".event-doc-link")).toHaveCount(4);
  await expect(card.locator('[data-doc="payment"]')).toHaveClass(/event-doc-link--muted/);
  await expect(card.getByRole("link", { name: "Payment" })).toHaveCount(0);
});

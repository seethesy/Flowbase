import { test, expect } from "../auth-fixture";
import { juniper, lead } from "../fixtures";
import { browserDb, seedRecords, seedLeads } from "../database";
import * as schema from "../../../worker/db/schema";
import { eq } from "drizzle-orm";

// FLOW-435 Q1 B: closed value is the record's proposal totals (current versions).
async function seedProposal(eventId: string, totalCents: number) {
  await browserDb(async (db) => {
    const [proposal] = await db.insert(schema.proposals).values({ eventId, title: "Proposal", stage: "closed" }).returning({ id: schema.proposals.id });
    const [version] = await db.insert(schema.proposalVersions).values({
      proposalId: proposal.id,
      number: 1,
      status: "ready",
      completedAt: new Date(),
      docx: { key: `p/${proposal.id}.docx`, fileName: "p.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1 },
      pricing: { lines: [], percentRows: [], subtotalCents: totalCents, totalCents },
    }).returning({ id: schema.proposalVersions.id });
    await db.update(schema.proposals).set({ currentVersionId: version.id }).where(eq(schema.proposals.id, proposal.id));
  });
}

test("the lead dashboard shows real conversion, closed value from proposals and response time by source", async ({
  page,
}) => {
  // Each lead is its own Events record (FLOW-375), so no separate event is
  // seeded: it would count as one more lead.
  await seedRecords({ clients: [juniper()] });
  const receivedAt = new Date(Date.now() - 86_400_000).toISOString();
  const firstRespondedAt = new Date(
    Date.parse(receivedAt) + 7_200_000,
  ).toISOString();
  const closedA = lead({
    receivedAt,
    firstRespondedAt,
    // Its own record reached Closed (FLOW-375): converted and closed business.
    status: "closed",
    convertedClientId: juniper().id,
    budget: "$50k",
    purchased: true,
  });
  const closedB = lead({
    receivedAt,
    firstRespondedAt,
    // Its own record reached Closed (FLOW-375): converted and closed business.
    status: "closed",
    convertedClientId: juniper().id,
  });
  await seedLeads([
    closedA,
    closedB,
    lead({ receivedAt }),
    lead({
      receivedAt,
      source: "Thumbtack",
      status: "pitching",
      budget: "$5,000",
    }),
    lead({ receivedAt, source: "Thumbtack", status: "pitching" }),
  ]);
  await seedProposal(closedA.id, 1_000_000);
  await seedProposal(closedB.id, 750_000);
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/leads/dashboard") asked.push(url.search);
  });
  await page.goto("/#/leads/dashboard");
  await expect(
    page.getByRole("heading", { name: "Lead dashboard", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Conversion rate 40%/ }),
  ).toBeVisible();
  await expect(page.getByText("$17,500").first()).toBeVisible();
  await expect(page.getByText("From proposal totals")).toBeVisible();
  const sources = page.getByRole("table").first();
  await expect(sources.getByText("Bark")).toBeVisible();
  await expect(sources.getByText("1 / 2")).toBeVisible();
  await expect(sources.getByText("2h 0m").first()).toBeVisible();
  await expect(page.getByText("By salesperson")).toBeVisible();
  await page.getByLabel("From").fill("2026-10-01");
  await expect.poll(() => asked.at(-1)).toContain("from=2026-10-01");
});

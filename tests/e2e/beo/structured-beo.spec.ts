import { eq } from "drizzle-orm";
import type { Page } from "@playwright/test";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import * as s from "../../../worker/db/schema";
import { defaultPublishedTemplate, ensureBaseTemplates } from "../../../worker/records/settings/document-templates";
import { buildBeoDocument } from "../../../shared/structured-beo";
import { structuredDocumentSchema, type StructuredDocument } from "../../../shared/structured-document";

// FLOW-521 as the seeded Admin on a BEO built from a structured proposal: a
// newer proposal version shows "Proposal changed" and Review changes brings in
// the guests and menu while keeping the timeline and custom sections (AC3);
// a timeline edit after approval is listed under "Changed since approval"
// (AC4). The proposal versions and BEO are seeded; invented names only.

const ids = {
  proposal: "f0000000-0000-4000-8000-000000000521",
  v1: "f0000000-0000-4000-8000-0000000005a1",
  v2: "f0000000-0000-4000-8000-0000000005a2",
  beo: "f0000000-0000-4000-8000-0000000005b1",
};
const file = { key: "proposal/synthetic/proposal.pdf", fileName: "Fall gala - Proposal.pdf", contentType: "application/pdf", size: 1000 };
const menu = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `m${index}`, recipeId: null, name: `Synthetic dish ${index + 1}`, group: index < 4 ? "Appetizers" : "Entrées" }));

async function seed({ approved = false } = {}) {
  await seedRecords({ clients: [juniper()], events: [{ ...fallGala(), guestCount: 55, endTime: "22:00" }] });
  await browserDb(async (db) => {
    await ensureBaseTemplates(db);
    const proposalTemplate = await defaultPublishedTemplate(db, "proposal");
    const beoTemplate = await defaultPublishedTemplate(db, "beo");
    const version = (guests: string, dishes: number): StructuredDocument => structuredDocumentSchema.parse({
      templateId: proposalTemplate.templateId, templateVersionId: proposalTemplate.id, templateVersion: proposalTemplate.number,
      values: { guestCount: guests }, catering: { perGuestCents: 4_500, menuItems: menu(dishes), customItems: [] },
      schedule: [{ id: "row1", time: "6pm", description: "Doors open" }],
    });
    await db.insert(s.proposals).values({ id: ids.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal", stage: "closing" });
    const completedAt = new Date("2026-11-01T12:00:00Z");
    await db.insert(s.proposalVersions).values([
      { id: ids.v1, proposalId: ids.proposal, number: 1, status: "ready", pdf: file, completedAt, document: version("45", 8), templateVersionId: proposalTemplate.id },
      { id: ids.v2, proposalId: ids.proposal, number: 2, status: "ready", pdf: file, completedAt, document: version("55", 9), templateVersionId: proposalTemplate.id },
    ]);
    await db.update(s.proposals).set({ currentVersionId: approved ? ids.v1 : ids.v2 }).where(eq(s.proposals.id, ids.proposal));
    const built = buildBeoDocument({
      template: beoTemplate,
      version: { proposalId: ids.proposal, versionId: ids.v1, versionNumber: 1, document: version("45", 8) },
      values: { guestCount: "45" }, drinks: [], rentals: [], transportation: "", components: "",
    });
    const document: StructuredDocument = {
      ...built,
      customSections: [{ id: "c1", title: "Synthetic parking note", content: { type: "doc", content: [] }, lines: [] }],
      beo: { ...built.beo!, timeline: [...built.beo!.timeline, { id: "row2", time: "7pm", what: "Dinner service", who: "Synthetic captain" }] },
    };
    await db.insert(s.beos).values({
      id: ids.beo, eventId: fallGala().id, snapshot: {}, document, sourceProposalId: ids.proposal, sourceVersionId: ids.v1,
      ...(approved && { status: "approved" as const, approvedAt: new Date("2026-11-02T12:00:00Z") }),
    });
  });
}

async function storage(page: Page) {
  await page.route(/\.r2\.cloudflarestorage\.com\//, (route) =>
    route.fulfill({ status: route.request().method() === "PUT" ? 200 : 404, headers: { "Access-Control-Allow-Origin": "*" } }));
}

test("a newer proposal version shows Proposal changed; Review changes brings in guests and menu and keeps the timeline and custom sections (AC3)", async ({ page }) => {
  await seed();
  await storage(page);
  await page.goto(`/#/events/${fallGala().id}/beo/${ids.beo}`);
  await expect(page.getByText("Built from Proposal v1 (Gala proposal)").first()).toBeVisible();
  const changed = page.getByRole("status").filter({ hasText: "Proposal changed (v2)" });
  await expect(changed).toContainText("Guests: 45 → 55");
  await expect(changed).toContainText("Menu");
  await changed.getByRole("button", { name: "Review changes" }).click();
  await expect(changed).toBeHidden();

  const menuBlock = page.getByRole("region", { name: "MENU" });
  await expect(menuBlock).toContainText("For 55 guests");
  await expect(menuBlock).toContainText("Synthetic dish 9");
  await expect(page.getByLabel("What happens in timeline row 2")).toHaveValue("Dinner service");
  await expect(page.getByLabel("Title of custom section 1")).toHaveValue("Synthetic parking note");

  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // Saved: the PDF is in Documents and the BEO is built from v2.
  await expect(page.getByText("No unsaved changes", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Built from Proposal v2 (Gala proposal)").first()).toBeVisible();
  const [row] = await browserDb((db) => db.select({ sourceVersionId: s.beos.sourceVersionId }).from(s.beos).where(eq(s.beos.id, ids.beo)));
  expect(row.sourceVersionId).toBe(ids.v2);
});

test("a timeline edit after approval is listed under Changed since approval (AC4)", async ({ page }) => {
  await seed({ approved: true });
  await storage(page);
  await page.goto(`/#/events/${fallGala().id}/beo/${ids.beo}`);
  await page.getByLabel("Time for timeline row 1").fill("6:30pm");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("No unsaved changes", { exact: true })).toBeVisible({ timeout: 30_000 });
  const panel = page.getByRole("region", { name: "Changed since approval" });
  await expect(panel).toContainText("Timeline", { timeout: 30_000 });
});

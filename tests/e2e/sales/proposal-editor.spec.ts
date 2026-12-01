import { eq } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import { approvalRequests, proposalEditLocks, proposals, proposalVersions } from "../../../worker/db/schema";
import { DOCX_TYPE } from "../../../shared/proposals";
import { syntheticProposalTemplate, TEMPLATE_MENU_LINE } from "../../fixtures/proposals/synthetic-proposal-template";

// FLOW-401 as the seeded Admin: the current version opens in the document editor,
// an edit is saved as a new version (uploaded through the normal path), a draft
// survives closing the tab, and a second editor sees the lock. E2E has no file
// storage: the signed storage links are answered here and the upload is kept.

const gala = { proposal: "f0000000-0000-4000-8000-000000000401", v1: "a0000000-0000-4000-8000-000000004011" };
const template = Buffer.from(syntheticProposalTemplate());

async function seedProposal() {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await browserDb(async (db) => {
    await db.insert(proposals).values({ id: gala.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal", stage: "negotiation" });
    await db.insert(proposalVersions).values({ id: gala.v1, proposalId: gala.proposal, number: 1, status: "ready", completedAt: new Date(),
      docx: { key: "proposal/gala/v1/proposal.docx", fileName: "Gala.docx", contentType: DOCX_TYPE, size: template.length } });
    await db.update(proposals).set({ currentVersionId: gala.v1 }).where(eq(proposals.id, gala.proposal));
    await db.insert(approvalRequests).values({ subjectType: "proposal_version", subjectId: gala.v1, summary: "Gala", approverRole: "admin", status: "approved" });
  });
}

// Storage: the current version's file, and whatever the editor uploads.
async function storage(page: Page) {
  const uploads: Buffer[] = [];
  await page.route(/\.r2\.cloudflarestorage\.com\//, async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      uploads.push(request.postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" } });
    }
    return route.fulfill({ body: template, contentType: DOCX_TYPE, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  return uploads;
}
const documentBox = (page: Page) => page.getByRole("textbox", { name: "Proposal document" });

test("edits a price and a menu line and saves them as a new version (AC1, AC2)", async ({ page }) => {
  await seedProposal();
  const uploads = await storage(page);
  await page.goto(`/#/events/${fallGala().id}?proposal=${gala.proposal}`);
  const drawer = page.getByRole("dialog", { name: "Gala proposal" });
  await expect(drawer.getByText("Current version approval: approved")).toBeVisible();
  await drawer.getByRole("link", { name: "Edit document" }).click();
  await expect(page).toHaveURL(new RegExp(`#/proposals/${gala.proposal}/edit$`));

  const doc = documentBox(page);
  await expect(doc).toContainText(TEMPLATE_MENU_LINE);
  // The header's logo picture and the tables come through (ProseMirror adds its
  // own separator images, which aren't content).
  await expect(page.getByRole("textbox", { name: "Header" }).locator("img:not(.ProseMirror-separator)")).toHaveCount(1);
  await expect(doc.locator("table")).toHaveCount(2);
  await doc.getByText(TEMPLATE_MENU_LINE).click({ clickCount: 3 });
  await page.keyboard.type("Sample lemon salmon");
  await doc.getByText("$650.00").click({ clickCount: 3 });
  await page.keyboard.type("$700.00");
  await expect(page.getByText("Unsaved changes, kept on this device")).toBeVisible();
  await page.getByRole("button", { name: "Save as new version" }).click();

  // Back on the proposal: version 2 is current, and its approval starts over.
  await expect(page).toHaveURL(new RegExp(`#/events/${fallGala().id}\\?proposal=${gala.proposal}`));
  const versions = page.getByRole("dialog", { name: "Gala proposal" }).getByRole("list", { name: "Versions" });
  await expect(versions).toContainText("Version 2 (current)");
  await expect(page.getByRole("dialog", { name: "Gala proposal" }).getByText("Current version approval: approved")).toHaveCount(0);
  // The uploaded file is a Word document with the edits.
  expect(uploads).toHaveLength(1);
  const saved = strFromU8(unzipSync(new Uint8Array(uploads[0]))["word/document.xml"]);
  expect(saved).toContain("Sample lemon salmon");
  expect(saved).toContain("$700.00");
  expect(saved).not.toContain(TEMPLATE_MENU_LINE);
});

// The first tab stays open (the test fixture closes it); a second tab of the same
// browser stands for reopening after the first was closed.
test("offers the unsaved local draft after the tab is closed (AC3)", async ({ page, context }) => {
  await seedProposal();
  await storage(page);
  await page.goto(`/#/proposals/${gala.proposal}/edit`);
  const doc = documentBox(page);
  await expect(doc).toContainText(TEMPLATE_MENU_LINE);
  await doc.getByText(TEMPLATE_MENU_LINE).click({ clickCount: 3 });
  await page.keyboard.type("Draft-only dish");
  await expect(page.getByText("Unsaved changes, kept on this device")).toBeVisible();
  // The draft is kept on this device without saving.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("flowbase.proposal-edit.")))).toBe(true);

  const reopened = await context.newPage();
  await storage(reopened);
  await reopened.goto(`/#/proposals/${gala.proposal}/edit`);
  await expect(reopened.getByText(/You have unsaved changes from .* on this device\./)).toBeVisible();
  await expect(documentBox(reopened)).not.toContainText("Draft-only dish");
  await reopened.getByRole("button", { name: "Restore them" }).click();
  await expect(documentBox(reopened)).toContainText("Draft-only dish");
});

test("a second editor sees the lock, reads read-only and can take over (AC4)", async ({ page }) => {
  await seedProposal();
  await storage(page);
  // Someone else has had it open for a minute.
  await browserDb(async (db) => {
    await db.insert(proposalEditLocks).values({ proposalId: gala.proposal, userId: "c0000000-0000-4000-8000-000000000401",
      startedAt: new Date(Date.now() - 60_000), heartbeatAt: new Date() });
  });
  await page.goto(`/#/proposals/${gala.proposal}/edit`);
  await expect(page.getByText(/is editing this proposal \(since .*\)\. You're viewing it read-only\./)).toBeVisible();
  const doc = documentBox(page);
  await expect(doc).toContainText(TEMPLATE_MENU_LINE);
  await expect(doc).toHaveAttribute("contenteditable", "false");
  await expect(page.getByRole("button", { name: "Save as new version" })).toBeDisabled();

  await page.getByRole("button", { name: "Take over" }).click();
  await page.getByRole("dialog", { name: "Take over editing?" }).getByRole("button", { name: "Take over" }).click();
  await expect(page.getByText(/is editing this proposal/)).toHaveCount(0);
  await expect(doc).toHaveAttribute("contenteditable", "true");
});

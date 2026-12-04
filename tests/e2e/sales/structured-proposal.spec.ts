import { eq } from "drizzle-orm";
import type { Page } from "@playwright/test";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { browserDb, seedRecords } from "../database";
import { events, proposals, proposalVersions } from "../../../worker/db/schema";

// FLOW-517 as the seeded Admin: New from template opens the structured editor
// with the event's details, a custom section is added, the client preview
// renders, and Save as new version uploads the Word and PDF files with the
// document. E2E has no file storage: the signed links are answered here.

const gala = { proposal: "f0000000-0000-4000-8000-000000000517" };

async function seedProposal() {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await browserDb(async (db) => {
    await db.insert(proposals).values({ id: gala.proposal, eventId: fallGala().id, clientId: juniper().id, title: "Gala proposal", stage: "negotiation" });
  });
}

async function storage(page: Page) {
  const uploads: Buffer[] = [];
  await page.route(/\.r2\.cloudflarestorage\.com\//, async (route) => {
    if (route.request().method() === "PUT") {
      uploads.push(route.request().postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*" } });
    }
    return route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  return uploads;
}

test("New from template fills the event's details and saves a structured version (AC1, AC2, AC4, AC6)", async ({ page }) => {
  await seedProposal();
  const uploads = await storage(page);
  await page.goto(`/#/proposals/${gala.proposal}/edit?new=template`);
  await expect(page.getByRole("navigation", { name: "Proposal and version" })).toContainText("New from template");
  await expect(page.getByRole("spinbutton", { name: "# of Guests" })).toHaveValue("120");
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2026-11-14");

  // AC2: the guest count saves to the event and the locked Contract shows it.
  const guests = page.getByRole("spinbutton", { name: "# of Guests" });
  await guests.fill("50");
  await guests.blur();
  await expect(page.getByRole("region", { name: "Contract" })).toContainText("for 50 guests");
  await expect.poll(async () => (await browserDb((db) => db.select({ n: events.guestCount }).from(events).where(eq(events.id, fallGala().id))))[0].n).toBe(50);

  await page.getByRole("button", { name: "Add custom section" }).click();
  await page.getByRole("textbox", { name: "Title of custom section 1" }).fill("String trio");
  await expect(page.getByRole("status").filter({ hasText: "Draft · unsaved changes" })).toBeVisible();

  await page.getByRole("button", { name: "Client preview" }).click();
  await expect(page.locator("svg.document-preview-page").first()).toBeVisible();
  await page.getByRole("button", { name: "Back to editor" }).click();

  await page.getByRole("button", { name: "Save as new version" }).click();
  await expect(page).toHaveURL(new RegExp(`#/proposals/${gala.proposal}$`), { timeout: 30_000 });
  expect(uploads).toHaveLength(2);
  const kinds = uploads.map((file) => file.subarray(0, 4).toString("latin1")).sort();
  expect(kinds).toEqual(["%PDF", "PK\u0003\u0004"]);
  const rows = await browserDb((db) => db.select().from(proposalVersions).where(eq(proposalVersions.proposalId, gala.proposal)));
  expect(rows).toHaveLength(1);
  expect(rows[0].templateVersionId).not.toBeNull();
  expect((rows[0].document as { customSections: { title: string }[] }).customSections.map((one) => one.title)).toEqual(["String trio"]);
});

import { test, expect } from "../auth-fixture";
import { lead } from "../fixtures";
import { seedLeads } from "../database";

// FLOW-436: the Lead contact card has no Edit button of its own (the page's
// Edit lead edits it, FLOW-718), and the record's warnings sit beside the title, where a click
// says why and Dismiss hides them for everyone.
const card = (page: import("@playwright/test").Page, name: string) =>
  page.locator("section.panel", { has: page.getByRole("heading", { name, exact: true }) });

test("the page's Edit changes the lead's email and phone; the Lead contact card has no Edit lead (AC1)", async ({ page }) => {
  const seeded = lead({ name: "Maya Ortiz", email: "maya@example.com", phone: "" });
  await seedLeads([seeded]);
  await page.goto(`/#/events/${seeded.id}/operations`);
  await expect(card(page, "Lead contact")).toBeVisible();
  await expect(card(page, "Lead contact").getByRole("button", { name: /Edit/ })).toHaveCount(0);
  // FLOW-718: the ops page has no event Edit; its header's Edit lead edits the lead cards.
  await expect(page.locator(".record-heading").getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await page.locator(".record-heading").getByRole("button", { name: "Edit lead", exact: true }).click();
  await card(page, "Lead contact").getByRole("textbox", { name: "Email" }).fill("maya.o@example.com");
  await card(page, "Lead contact").getByRole("textbox", { name: "Phone" }).fill("2025550199");
  await page.locator(".record-heading").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".record-heading").getByRole("button", { name: "Edit lead", exact: true })).toBeVisible();
  await page.reload();
  await expect(card(page, "Lead contact")).toContainText("maya.o@example.com");
  await expect(card(page, "Lead contact")).toContainText("(202) 555-0199");
});

test("a lead with no date shows Needs review beside the title; Dismiss hides it for good (AC2, AC3)", async ({ page }) => {
  const seeded = lead({ name: "Noah Kim", eventDate: null });
  await seedLeads([seeded]);
  await page.goto("/#/leads");
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Noah Kim", exact: true }) });
  await expect(row).toBeVisible();
  // FLOW-706: the Leads table flags only a lead with neither a client nor a
  // contact name; Noah's warning shows on the record's page.
  await expect(row.getByText("Needs review")).toHaveCount(0);

  await page.goto(`/#/events/${seeded.id}/operations`);
  const badge = page.locator(".record-heading").getByRole("button", { name: /Needs review/ });
  await expect(badge).toBeVisible();
  // Not inside any card.
  await expect(card(page, "Lead contact").getByText("Needs review")).toHaveCount(0);
  await badge.click();
  const popover = page.getByRole("dialog", { name: "Warnings" });
  await expect(popover).toContainText("No event date");
  await popover.getByRole("button", { name: "Dismiss" }).click();
  await expect(badge).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Noah Kim", level: 1 })).toBeVisible();
  await expect(page.locator(".record-heading").getByRole("button", { name: /Needs review/ })).toHaveCount(0);
  // The history row is checked in tests/db/leads/lead-warnings.test.ts.
  await page.goto("/#/leads");
  await expect(row).toBeVisible();
  await expect(row.getByText("Needs review")).toHaveCount(0);
});

import { randomUUID } from "node:crypto";
import { test, expect, signedInUser } from "../auth-fixture";
import { browserDb, seedRecords } from "../database";
import { fallGala, juniper } from "../fixtures";
import { startEditing, select, inspector, inspectorTab, saveAndExit } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";
import { addLocalDays, businessTimeToUtc, utcToBusinessTime } from "../../../shared/time";
import * as s from "../../../worker/db/schema";

test.use({ openCards: false });

test("FLOW-600: glance fields have a shared saved order and refuse a seventh", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await expect(page.locator(".glance-tile")).toHaveCount(6);
  await startEditing(page);
  await select(page, page.locator('[data-block-id="at-a-glance"]').first(), "At a glance");
  await inspectorTab(page, "Content");
  await expect(inspector(page).getByText("6 of 6", { exact: true })).toBeVisible();
  await expect(inspector(page).getByRole("checkbox", { name: "Venue", exact: true })).toBeDisabled();
  await inspector(page).getByRole("button", { name: "Remove readiness", exact: true }).click();
  await inspector(page).getByRole("checkbox", { name: "Venue", exact: true }).check();
  await inspector(page).getByRole("button", { name: "Move venue up", exact: true }).click();
  await expectNoCrowding(page.locator(".glance-tiles"));
  await expectNoCrowding(inspector(page).locator(".glance-content"));
  await saveAndExit(page);
  await page.reload();
  await expect(page.locator(".glance-tile small")).toHaveText(["When", "Client", "Address", "Guests", "Venue", "Staff"]);
});

test("FLOW-601/604: the Event layout removes old tools, keeps card edit scoped, and has no page Print", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const details = page.locator('[data-block-id="event-details"]');
  await expect(details).toBeVisible();
  for (const removed of ["lead-contact", "planning", "timeline", "communication-log", "booking", "beo", "equipment-holds", "rental-requests", "consumable-needs", "tasks", "trucks", "closeout", "files", "history"])
    await expect(page.locator(`[data-block-id="${removed}"]`)).toHaveCount(0);
  await expect(page.locator('[data-block-id="drinks"]')).toHaveCount(0);
  await expect(page.locator(".record-page-heading").getByRole("button", { name: /Print/ })).toHaveCount(0);
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(details.getByRole("spinbutton", { name: "Guests" })).toBeVisible();
  await expect(page.locator('[data-block-id="event-notes"] textarea')).toHaveCount(0);
  await details.getByRole("spinbutton", { name: "Guests" }).fill("155");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await page.reload();
  await expect(details).toContainText("155");
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await details.getByRole("spinbutton", { name: "Guests" }).fill("999");
  await details.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard", exact: true }).click();
  await expect(details).toContainText("155");
  await startEditing(page);
  await select(page, page.locator('[data-block-id="at-a-glance"]').first(), "At a glance");
  await inspectorTab(page, "Content");
  await expectNoCrowding(page.locator(".record-page-heading"));
  await expectNoCrowding(details);
});

test("FLOW-603: answers, overdue dates and closed groups are shared with Production", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const today = utcToBusinessTime(new Date()).date;
  const event = { ...fallGala(), date: addLocalDays(today, 2), productionLeadId: signedInUser.id };
  await seedRecords({ clients: [juniper()], events: [event] });
  await browserDb(async (db) => {
    for (const [index, state] of (["open", "open", "answered", "dismissed"] as const).entries()) {
      const id = randomUUID();
      await db.insert(s.readinessQuestions).values({ id, eventId: event.id, question: `Loading question ${index + 1}`, dueAt: businessTimeToUtc(addLocalDays(today, -3), "12:00"), createdBy: signedInUser.id });
      if (state !== "open") await db.insert(s.readinessResponses).values({ eventId: event.id, checkKey: `manual:${id}`, signature: id, state, response: state === "answered" ? "Confirmed" : "Not needed", respondedBy: signedInUser.id, respondedAt: new Date() });
    }
  });
  await page.goto(`/#/events/${event.id}`);
  await page.getByRole("button", { name: "Unfold Production list" }).click();
  const questions = page.getByRole("region", { name: "Readiness questions" });
  await expect(questions.getByRole("button", { name: "Open 2" })).toBeVisible();
  await expect(questions.getByRole("button", { name: "Answered 1" })).toBeVisible();
  const row = questions.locator("article", { hasText: "Loading question 1" });
  await expect(row.locator(".readiness-overdue")).toContainText("3 days ago");
  await row.getByRole("button", { name: "Answer", exact: true }).click();
  await row.getByRole("textbox", { name: "Answer", exact: true }).fill("Use the east entrance");
  await row.getByRole("button", { name: "Save answer" }).click();
  await questions.getByRole("button", { name: "Answered 2" }).click();
  await expect(row).toContainText("Use the east entrance");
  await expect(row).toContainText(signedInUser.name);
  await page.goto("/#/production");
  await questions.getByRole("button", { name: "Answered 2" }).click();
  await expect(questions).toContainText("Use the east entrance");
  await row.getByRole("button", { name: "Edit answer" }).click();
  await startEditing(page);
  await select(page, page.locator('[data-block-id="readiness"]').first(), "Readiness questions");
  await expectNoCrowding(row);
});

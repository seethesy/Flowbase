import { test, expect, databaseTest, mockBrowserAuth } from "../auth-fixture";
import { lead } from "../fixtures";
import { seedLeads } from "../database";
import { seedUsers } from "../../../worker/db/seed";
import { startEditing, cancelEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";

// FLOW-708: Sales › Overview's four tiles and Needs action above the pipeline
// table, at 1280 with the editor open.
test("Sales overview shows the four tiles, Needs action and See all leads at 1280 with the editor open", async ({ page }) => {
  const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  await seedLeads([
    lead({ name: "Casey Closing", eventName: "Closing gala", status: "closing", eventDate: soon }),
    lead({ name: "Pat Pitch", status: "p_sent" }),
  ]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/sales/overview");
  const tiles = page.locator('[data-block-id="sales-tiles"]');
  for (const name of ["Booked this month", "Pipeline value", "Conversion", "Events in the next 7 days"])
    await expect(tiles.getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
  const needsAction = page.getByRole("list", { name: "Needs action" });
  const closing = needsAction.getByRole("listitem").filter({ hasText: "Closing gala" });
  await expect(closing).toContainText("Contract not signed");
  await expect(page.locator('[data-block-id="needs-action"]').getByRole("link", { name: "See all leads" })).toHaveAttribute("href", "#/leads");
  // The pipeline table stays below (P creation to Lost has no other list).
  await expect(page.getByRole("row").filter({ hasText: "Pat Pitch" })).toBeVisible();
  await startEditing(page);
  await expectNoCrowding(tiles.locator(".kpi-grid"));
  await expectNoCrowding(closing);
  await cancelEditing(page);
  await closing.getByRole("link", { name: "Closing gala" }).click();
  await expect(page).toHaveURL(/#\/events\//);
});

databaseTest("a role without Leads read sees no Sales tiles", async ({ page }) => {
  const user = seedUsers.find((user) => user.role === "staff")!;
  await mockBrowserAuth(page, { userId: user.id });
  await page.goto("/#/sales/overview");
  await expect(page.locator("main")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Booked this month/ })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Needs action" })).toHaveCount(0);
});

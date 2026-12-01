import { test, expect, mockBrowserAuth } from "../auth-fixture";
import { seedUsers } from "../../../worker/db/seed";
import { lead } from "../fixtures";
import { seedLeads } from "../database";

// FLOW-273 against the real Worker and database: Leads columns (add Guests, hide
// and reorder, drag a width), and a field added to the lead page's boxes showing
// up as an input in Edit mode.
const salesperson = seedUsers.find((user) => user.role === "salesperson")!;

test("adds Guests, hides Source and resizes a column on Leads, for everyone (FLOW-254 AC1, AC2)", async ({ page, browser }) => {
  await seedLeads([lead({ name: "Maya Ortiz", source: "Bark", guestCount: 80, assignedSalespersonId: salesperson.id })]);
  await page.goto("/#/leads");
  await expect(page.getByRole("columnheader", { name: "Source" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Guests" })).toHaveCount(0);

  await page.getByRole("button", { name: "Edit screen text" }).click();
  await page.getByRole("button", { name: "Columns" }).click();
  const picker = page.getByRole("dialog", { name: "Columns" });
  await picker.getByRole("checkbox", { name: "Show Guests" }).click();
  await picker.getByRole("checkbox", { name: "Show Source" }).click();
  // Guests goes to the far right; move it left twice.
  await picker.getByRole("button", { name: "Move Guests left" }).click();
  await picker.getByRole("button", { name: "Move Guests left" }).click();
  await picker.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("columnheader", { name: "Source" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Guests" })).toBeVisible();

  // Column width: focus the handle and press the arrow keys (FLOW-273).
  const handle = page.getByRole("separator", { name: "Resize Guests" });
  await handle.focus();
  for (let i = 0; i < 5; i += 1) await handle.press("ArrowRight");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit screen text" })).toBeVisible();
  // The saved width is applied to the header (the table may lay out wider).
  await expect(page.getByRole("columnheader", { name: "Guests" })).toHaveAttribute("style", /width: \d+px/);
  await expect(page.getByRole("separator", { name: "Resize Guests" })).toHaveCount(0);

  // Everyone sees the same columns and the width, and the Guests value.
  const context = await browser.newContext();
  const other = await context.newPage();
  await mockBrowserAuth(other, { userId: salesperson.id });
  await other.goto("/#/leads");
  await expect(other.getByRole("columnheader", { name: "Guests" })).toBeVisible();
  await expect(other.getByRole("columnheader", { name: "Source" })).toHaveCount(0);
  await expect(other.getByRole("row").filter({ hasText: "Maya Ortiz" }).getByRole("cell", { name: "80", exact: true })).toBeVisible();
  await context.close();
});

// The lead page and its field-box layout (FLOW-255 AC1 on leads.detail) were
// retired by FLOW-386: a lead opens the Event page, whose lead cards edit the
// lead fields (tests/e2e/leads/leads.spec.ts).

import { test, expect, mockBrowserAuth } from "../auth-fixture";
import * as s from "../../../worker/db/schema";
import { seedUsers } from "../../../worker/db/seed";
import { emptyLayout, type LayoutDoc } from "../../../shared/layout";
import { browserDb } from "../database";

// Notes docs (FLOW-355/356): the Notes tab on Staffing, Marketing and
// Documents, the pinned Notes cards, and a live-edit Note edited in normal
// mode by the role the Admin picked. Synthetic titles and text only.

test("the Notes tabs list the same docs, and the pinned one fills every Notes card (FLOW-356, FLOW-355 AC4)", async ({ page }) => {
  await page.goto("/#/documents/notes");
  const title = page.getByLabel("New note title");
  await title.fill("Kitchen rules");
  await page.getByRole("button", { name: "New note" }).click();
  await expect(page).toHaveURL(/#\/notes\/[0-9a-f-]+$/);
  const kitchenNote = page.url();
  // FLOW-607: the note page keeps Linked records and History in its rail.
  await expect(page.locator('[data-block-id="linked-records"]')).toContainText("Not placed on a page.");
  await expect(page.locator('[data-block-id="history"]')).toContainText("Last edited by");
  await expect(page.locator(".page-heading").getByText("Pinned", { exact: true })).toHaveCount(0);
  await page.goto("/#/documents/notes");
  await title.fill("Bar rules");
  await page.getByRole("button", { name: "New note" }).click();
  await expect(page).toHaveURL(/#\/notes\/[0-9a-f-]+$/);

  // The same list on Marketing: pin Kitchen rules there.
  await page.goto("/#/marketing/notes");
  const rows = page.getByRole("list", { name: "Notes" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: "Kitchen rules" }).getByRole("button", { name: "Pin" }).click();
  await expect(rows.first()).toContainText("Kitchen rules");
  await expect(rows.first()).toContainText("Pinned");

  for (const path of ["/#/documents/overview", "/#/marketing/overview", "/#/staffing/schedule"]) {
    await page.goto(path);
    await expect(page.locator(".note-doc-heading h3")).toHaveText("Kitchen rules");
  }
  // Its page shows Pinned beside the title, and Linked records says where it shows.
  await page.goto(kitchenNote);
  await expect(page.locator(".page-heading").getByText("Pinned", { exact: true })).toBeVisible();
  await expect(page.locator('[data-block-id="linked-records"]')).toContainText("Shows in the Notes cards (pinned)");

  // Pinning another swaps it (AC3), seen from Staffing.
  await page.goto("/#/staffing/notes");
  await rows.filter({ hasText: "Bar rules" }).getByRole("button", { name: "Pin" }).click();
  await expect(rows.first()).toContainText("Bar rules");
  await expect(rows.filter({ hasText: "Kitchen rules" })).not.toContainText("Pinned");
  await page.goto("/#/documents/overview");
  await expect(page.locator(".note-doc-heading h3")).toHaveText("Bar rules");

  // Rename, then delete with Undo (AC2).
  await page.goto("/#/documents/notes");
  await rows.filter({ hasText: "Kitchen rules" }).getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("New title for Kitchen rules").fill("Kitchen house rules");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rows.filter({ hasText: "Kitchen house rules" })).toHaveCount(1);
  // FLOW-738: the row's Delete is outlined red, not filled.
  const noteDelete = rows.filter({ hasText: "Kitchen house rules" }).getByRole("button", { name: "Delete" });
  await expect(noteDelete).toHaveClass(/btn-danger-outline/);
  await expect(noteDelete).not.toHaveClass(/btn-danger(\s|$)/);
  await noteDelete.click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveCount(2);
  await page.goto("/#/marketing/notes");
  await expect(rows.filter({ hasText: "Kitchen house rules" })).toHaveCount(1);
});

test("a Note the Admin let Marketing edit is edited in normal mode, autosaved and saved with Ctrl+S (FLOW-355 AC1, AC2)", async ({ page }) => {
  const layout: LayoutDoc = {
    ...emptyLayout(),
    blocks: [{ kind: "text", id: "note-1", variant: "note", text: "Post on Fridays", noteTitle: "Socials plan", editRoles: ["marketing"], x: 0, y: 0, w: 1, h: 1 }],
  };
  await browserDb((db) => db.insert(s.uiLayout).values({ pageKey: "marketing.socials", layout }));
  const marketer = seedUsers.find((user) => user.role === "marketing")!;
  await mockBrowserAuth(page, { userId: marketer.id });
  await page.clock.install();
  await page.goto("/#/marketing/socials");
  const editor = page.getByRole("textbox", { name: "Socials plan" });
  await expect(editor).toContainText("Post on Fridays");
  await editor.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and Tuesdays");
  await expect(page.getByRole("status").filter({ hasText: "Unsaved changes" })).toBeVisible();
  // Autosave after a minute.
  await page.clock.runFor(60_000);
  await expect(page.getByRole("status").filter({ hasText: "Saved at" })).toBeVisible();
  // Ctrl+S saves at once.
  await editor.click();
  await page.keyboard.type(".");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status").filter({ hasText: "Saved at" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Socials plan" })).toContainText("Post on Fridays and Tuesdays.");
});

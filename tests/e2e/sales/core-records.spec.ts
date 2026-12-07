import { setTime } from "../time-input";
import { choose } from "../dropdown";
import { test, expect } from "../auth-fixture";
import { juniper } from "../fixtures";
import { seedRecords } from "../database";
import { seedUsers } from "../../../worker/db/seed";
import type { Page } from "@playwright/test";

// FLOW-607: no page-wide Edit; each fact card has its own Edit, Cancel and Save.
const card = (page: Page, id: string) => page.locator(`[data-block-id="${id}"]`);
const editCard = (page: Page, id: string) => card(page, id).getByRole("button", { name: "Edit", exact: true }).first().click();
const saveCard = (page: Page, id: string) => card(page, id).getByRole("button", { name: "Save", exact: true }).click();

test("client create, edit, archive and restore", async ({ page }) => {
  await seedRecords();
  await page.goto("/#/sales/network");
  await page.getByRole("button", { name: "New Client", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save client" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Name is required");
  await dialog.getByLabel("Name *", { exact: true }).fill("Orchard Events");
  await dialog
    .getByLabel("Contact name *", { exact: true })
    .fill("Avery Stone");
  await dialog
    .getByLabel("Email", { exact: true })
    .fill("avery@orchard.example");
  await dialog.getByRole("button", { name: "Save client" }).click();
  await expect(
    page.getByRole("heading", { name: "Orchard Events", level: 1 }),
  ).toBeVisible();

  // The Client facts card edits in place (FLOW-413, FLOW-607).
  await editCard(page, "client-facts");
  await page.getByLabel("Name", { exact: true }).fill("Orchard Events Co.");
  await saveCard(page, "client-facts");
  await expect(
    page.getByRole("heading", { name: "Orchard Events Co.", level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(
    page.getByRole("heading", { name: "Clients", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Orchard Events Co.")).toHaveCount(0);
  await page.getByLabel("Show archived").check();
  await page.getByRole("row", { name: /Orchard Events Co\./ })
    .getByRole("cell").first().click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("Archived", { exact: true })).toHaveCount(0);
});

test("event created at a venue picks up its address and areas, then edits", async ({
  page,
}) => {
  await seedRecords({ clients: [juniper()] });
  await page.goto("/#/sales/network?view=venues");
  await page.getByRole("button", { name: "New Venue", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name *", { exact: true }).fill("The Glasshouse");
  await dialog
    .getByLabel("Address", { exact: true })
    .fill("100 Garden Way, Arlington, VA");
  await choose(dialog.getByLabel("Jurisdiction"), "VA");
  await dialog.getByRole("button", { name: "Add area" }).click();
  await dialog.getByLabel("Area 1", { exact: true }).fill("Inside Tent");
  await dialog.getByRole("button", { name: "Add area" }).click();
  await dialog.getByLabel("Area 2", { exact: true }).fill("Outside Tent");
  await dialog.getByRole("button", { name: "Save venue" }).click();
  await expect(
    page.getByRole("heading", { name: "The Glasshouse", level: 1 }),
  ).toBeVisible();

  await page.goto("/#/events/overview");
  await page.getByRole("button", { name: "New event", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title *", { exact: true }).fill("Fall gala");
  await dialog.getByLabel("Date *", { exact: true }).fill("2026-11-14");
  await setTime(dialog, "Start time *", "18:00");
  // A label that wraps a <select> also contains its option text, so match the
  // start of the label instead of the whole string.
  await choose(dialog
    .getByLabel(/^Client(?! (name|type|email|phone)$)/), { label: "Juniper & Co." });
  await choose(dialog.getByLabel(/^Venue/), { label: "The Glasshouse" });
  await dialog.getByRole("button", { name: "Save event" }).click();
  await expect(
    page.getByRole("heading", { name: "Fall gala", level: 1 }),
  ).toBeVisible();
  // FLOW-601: Event details edits as its own card; areas live on Operations.
  const details = page.locator('[data-block-id="event-details"]');
  await expect(details.getByText("100 Garden Way, Arlington, VA", { exact: true })).toBeVisible();

  // Card edit edits the event in place (FLOW-335, FLOW-601), not in a drawer.
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await details.getByRole("spinbutton", { name: "Guests" }).fill("120");
  // Status changes in the dropdown under the title, not in Edit mode (FLOW-56,
  // FLOW-350).
  await expect(details.getByRole("combobox", { name: "Event status" })).toHaveCount(0);
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("spinbutton", { name: "Guests" })).toHaveCount(0);
  await expect(details.getByText("120", { exact: true })).toBeVisible();

  // The status is a pill picker (FLOW-251) under the title (FLOW-350).
  const status = page.locator("#main-content").getByRole("combobox", { name: "Event status" });
  await status.click();
  // Lost asks to confirm, with an optional reason (FLOW-375, FLOW-667).
  await page.getByRole("option", { name: "Lost" }).click();
  const lost = page.getByRole("alertdialog", { name: /as Lost\?$/ });
  await lost.getByRole("textbox", { name: "Reason (optional)" }).fill("Went with another caterer");
  await lost.getByRole("button", { name: "Mark lost", exact: true }).click();
  await expect(status).toHaveAttribute("data-value", "lost");
  await expect(page.getByRole("heading", { name: "Status", exact: true })).toHaveCount(0);
  // The areas and the History card (FLOW-350 A1) are on Operations (FLOW-601).
  await page.goto(`${page.url().split("?")[0]}/operations`);
  await expect(page.getByText("Inside Tent, Outside Tent", { exact: true })).toBeVisible();
  const history = page.getByRole("list", { name: "Status history" });
  await expect(history.getByText("Inquiry → Lost")).toBeVisible();
});

// FLOW-186: a save made from a copy another page has since changed is refused,
// and the form shows the current version.
test("a stale client save from a second page shows the conflict and the current version", async ({
  page,
  context,
}) => {
  const client = juniper();
  await seedRecords({ clients: [client] });
  const second = await context.newPage();
  await page.goto(`/#/clients/${client.id}`);
  await second.goto(`/#/clients/${client.id}`);
  // Both pages edit Client facts on the same version (in place, FLOW-413, FLOW-607).
  await editCard(page, "client-facts");
  await editCard(second, "client-facts");

  await second.getByLabel("Name", { exact: true }).fill("Juniper Holdings");
  await saveCard(second, "client-facts");
  await expect(
    second.getByRole("heading", { name: "Juniper Holdings", level: 1 }),
  ).toBeVisible();

  await page.getByLabel("Name", { exact: true }).fill("Juniper Events");
  await saveCard(page, "client-facts");
  await expect(page.getByRole("alert")).toContainText(
    "This client changed since you opened it",
  );
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Juniper Holdings",
  );
  // Saving from the current version works.
  await page.getByLabel("Name", { exact: true }).fill("Juniper Events");
  await saveCard(page, "client-facts");
  await expect(card(page, "client-facts").getByRole("button", { name: "Edit", exact: true }).first()).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Juniper Events", level: 1 }),
  ).toBeVisible();
});

// FLOW-352: a Person client is named for its Primary POC.
test("a Person client takes its POC's name, and renaming the POC renames it (FLOW-352 AC1, AC2)", async ({ page }) => {
  await seedRecords();
  await page.goto("/#/sales/network");
  await page.getByRole("button", { name: "New Client", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await choose(dialog.getByLabel("Type"), { label: "Person" });
  await expect(dialog.getByLabel("Name *", { exact: true })).toHaveCount(0);
  await dialog.getByLabel("Contact name *", { exact: true }).fill("Rowan Hale");
  await dialog.getByRole("button", { name: "Save client" }).click();
  await expect(page.getByRole("heading", { name: "Rowan Hale", level: 1 })).toBeVisible();

  // Edit is in place (FLOW-413, FLOW-607): the name isn't an input; the POC's
  // is, in the Contacts card.
  await editCard(page, "client-facts");
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
  await card(page, "client-facts").getByRole("button", { name: "Cancel", exact: true }).click();
  await editCard(page, "contacts");
  await page.getByLabel("Contact name *", { exact: true }).fill("Rowan Hale-Ito");
  await saveCard(page, "contacts");
  await expect(page.getByRole("heading", { name: "Rowan Hale-Ito", level: 1 })).toBeVisible();

  // Back to Organization: the name stays and is editable again.
  await editCard(page, "client-facts");
  await choose(page.getByLabel("Type", { exact: true }), { label: "Organization" });
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Rowan Hale-Ito");
  await page.getByLabel("Name", { exact: true }).fill("Hale Events");
  await saveCard(page, "client-facts");
  await expect(page.getByRole("heading", { name: "Hale Events", level: 1 })).toBeVisible();
});

// FLOW-372: one page of cards, no tabs or Proposal tracker; Client facts (FLOW-607) edits
// in place; the Salesperson picker lists people by their role's levels (FLOW-688).
test("client page: cards on one page, Client facts edits in place", async ({ page }) => {
  await seedRecords({ clients: [juniper()] });
  await page.goto(`/#/clients/${juniper().id}`);
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByText("Proposal tracker")).toHaveCount(0);
  for (const heading of ["Client facts", "Contacts", "Events"])
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  await expect(page.getByText("Olivia Bennett", { exact: true })).toBeVisible();

  await page.getByTitle("Tags", { exact: true }).click();
  await page.getByRole("textbox", { name: "Tags" }).fill("vip, gala");
  await page.keyboard.press("Enter");
  await expect(page.getByTitle("Tags", { exact: true })).toHaveText("vip, gala");

  await page.getByTitle("Salesperson", { exact: true }).click();
  const options = await page.getByRole("listbox").last().getByRole("option").allTextContents();
  // FLOW-688: the picker follows each role's Leads and Events levels; seeded,
  // every role can own events, so every active person with an account is offered.
  for (const user of seedUsers.filter((user) => user.role !== "admin"))
    expect(options.some((text) => text.includes(user.name)), `${user.role} ${user.name}`).toBe(true);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByTitle("Tags", { exact: true })).toHaveText("vip, gala");
});

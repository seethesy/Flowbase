import { setTime } from "../time-input";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { utcToBusinessTime } from "../../../shared/time";
import { answerDialog } from "../dialog";

// The event hub (FLOW-57), reached from the client page and the event list. The
// calendar's way in is in calendar.spec.ts (FLOW-166).
test("the event hub opens from the client page and the event list", async ({
  page,
}) => {
  const event = { ...fallGala(), date: utcToBusinessTime(new Date()).date };
  await seedRecords({ clients: [juniper()], events: [event] });
  await page.goto(`/#/clients/${juniper().id}`);
  await page.getByRole("row", { name: /Fall gala/ }).getByRole("cell").first().click();
  await expect(page).toHaveURL(new RegExp(`#/events/${event.id}$`));
  await expect(
    page.getByRole("heading", { name: "Fall gala", level: 1 }),
  ).toBeVisible();
  for (const section of ["Event details", "Client", "Notes"])
    await expect(
      page.getByRole("heading", { name: section, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByText("Olivia Bennett (point of contact)", { exact: true }),
  ).toBeVisible();

  await page.locator('[data-block-id="client"]').getByRole("link", { name: "Juniper & Co.", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Juniper & Co.", level: 1 }),
  ).toBeVisible();

  // The events table on Events › Overview (FLOW-349 retired the /events list).
  await page.goto("/#/events/overview");
  // A row opens the event's page (FLOW-614).
  await page.locator(".calendar-events-table").getByRole("row", { name: /Fall gala/ }).getByRole("cell").nth(3).click();
  await expect(
    page.getByRole("heading", { name: "Notes", exact: true }),
  ).toBeVisible();
});

// FLOW-349: every way back to "all events" lands on Events › Overview. The
// old /events address is gone (FLOW-616).
test("All events and archiving open Events › Overview (FLOW-349)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto("/#/events/overview");
  await expect(page.locator(".fc-dayGridMonth-view")).toBeVisible();
  // AC1: the event page's back link.
  await page.goto(`/#/events/${fallGala().id}`);
  await page.getByRole("link", { name: "← All events" }).click();
  await expect(page).toHaveURL(/#\/events\/overview$/);
  // AC3: archiving from Operations returns to the Overview.
  await page.goto(`/#/events/${fallGala().id}/operations`);
  await page.locator(".record-heading").getByRole("button", { name: "Archive", exact: true }).click();
  // FLOW-667: the shared Archive question.
  await page.getByRole("alertdialog", { name: "Archive Fall gala?" }).getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page).toHaveURL(/#\/events\/overview$/);
});

// FLOW-335: Edit turns the event's own fields into inputs in place, in their
// cards, saved with one Save; Status (its own panel) and calculated values stay text.
test("edits the event's fields in place in each card and keeps them after a reload (FLOW-335)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const card = (name: string) => page.locator("section.panel", { has: page.getByRole("heading", { name, exact: true }) });
  const details = card("Event details");
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await setTime(details, "End time", "22:30");
  await details.getByRole("textbox", { name: "Address" }).fill("1 Elm St, Arlington, VA");
  await details.getByRole("spinbutton", { name: "Guests" }).fill("150");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await expect(details.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await card("Notes").getByRole("button", { name: "Edit", exact: true }).click();
  // FLOW-678: Notes is one rich-text block now (no separate Internal field).
  await card("Notes").getByRole("textbox", { name: "Event notes" }).click();
  await page.keyboard.type("Loading dock on the left.");
  await card("Notes").getByRole("button", { name: "Save", exact: true }).click();
  await page.reload();
  await expect(details).toContainText("10:30 PM");
  await expect(details).toContainText("1 Elm St, Arlington, VA");
  await expect(details).toContainText("150");
  await expect(card("Notes")).toContainText("Loading dock on the left.");
});

test("Cancel on the event page discards the changes in every card (FLOW-335 AC3)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  const details = page.locator('[data-block-id="event-details"]');
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  await details.getByRole("textbox", { name: "Address" }).fill("Elsewhere");
  await details.getByRole("button", { name: "Cancel", exact: true }).click();
  await answerDialog(page, "Discard");
  await expect(details).toContainText("100 Garden Way, Arlington, VA");
  await expect(page.getByText("Elsewhere")).toHaveCount(0);
  await page.reload();
  await expect(details).toContainText("100 Garden Way, Arlington, VA");
});

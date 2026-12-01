import { eq } from "drizzle-orm";
import { test, expect } from "../auth-fixture";
import { fallGala, juniper, lead } from "../fixtures";
import { browserDb, seedLeads, seedRecords } from "../database";
import { events } from "../../../worker/db/schema";

// FLOW-382: the lead page has no New event button or Add event form (a lead
// becomes an event at Negotiation); events already linked to it still list.
test("a lead page lists its linked events and offers no New event", async ({ page }) => {
  const linked = lead({ name: "Lena Linked", status: "negotiation" });
  await seedLeads([linked]);
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await browserDb((db) => db.update(events).set({ leadId: linked.id }).where(eq(events.id, fallGala().id)));

  await page.goto(`/#/leads/${linked.id}`);
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Linked events" }) });
  await expect(card.getByRole("link", { name: "Fall gala" })).toHaveAttribute("href", `#/events/${fallGala().id}`);
  await expect(page.getByRole("button", { name: "New event" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add event" })).toHaveCount(0);
  await expect(page.getByLabel("Start time")).toHaveCount(0);
});

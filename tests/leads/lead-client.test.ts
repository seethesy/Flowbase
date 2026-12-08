import { describe, expect, it } from "vitest";
import { leadClientName, leadEventLabel, leadNeedsNameReview } from "../../src/features/leads/lead-client";

// FLOW-706: the Leads and Sales tables' Client and Event columns.
const row = (overrides: { clientName?: string | null; name?: string; eventName?: string; eventType?: string; title?: string }) => ({
  clientName: overrides.clientName ?? null,
  name: overrides.name ?? "",
  eventName: overrides.eventName,
  eventType: overrides.eventType ?? "",
  latestEvent: overrides.title === undefined ? null : { id: "a0000000-0000-4000-8000-000000000001", title: overrides.title, startsAt: "2026-12-05T17:00:00.000Z" },
});

describe("Client column (FLOW-706)", () => {
  it("shows the event's client first, with no Needs review (AC1)", () => {
    const booked = row({ clientName: "Juniper & Co.", name: "" });
    expect(leadClientName(booked)).toBe("Juniper & Co.");
    expect(leadNeedsNameReview(booked)).toBe(false);
  });
  it("falls back to the contact's name, and needs review only with neither (AC2)", () => {
    expect(leadClientName(row({ name: "Maya Ortiz" }))).toBe("Maya Ortiz");
    expect(leadNeedsNameReview(row({ name: "Maya Ortiz" }))).toBe(false);
    expect(leadClientName(row({ name: "  " }))).toBeNull();
    expect(leadNeedsNameReview(row({ name: "  ", clientName: " " }))).toBe(true);
  });
});

describe("Event column (FLOW-706)", () => {
  it("keeps a real event name", () => {
    expect(leadEventLabel(row({ name: "Maya Ortiz", title: "Ortiz wedding" }))).toBe("Ortiz wedding");
  });
  it("shows the event type or Inquiry (null) instead of the person's name (AC3)", () => {
    expect(leadEventLabel(row({ name: "Maya Ortiz", title: "Maya Ortiz" }))).toBeNull();
    expect(leadEventLabel(row({ name: "maya ortiz ", title: "Maya Ortiz", eventType: "Wedding" }))).toBe("Wedding");
    expect(leadEventLabel(row({ name: "", title: "New inquiry" }))).toBeNull();
    expect(leadEventLabel(row({ name: "", eventName: "" }))).toBeNull();
  });
});

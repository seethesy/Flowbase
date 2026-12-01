import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action } from "../../shared/policy";
import type { CalendarEvent } from "../../shared/calendar";

// FLOW-409: the calendar's side panel always offers Open event, Open proposal
// and Open BEO to those who may read them, and says what is missing.
let allowed = new Set<Action>();
vi.mock("../../src/app/permissions", () => ({
  usePermissions: () => ({
    actor: { userId: "38000000-0000-4000-8000-000000000001", role: "admin" },
    can: (action: Action) => allowed.has(action),
  }),
}));
const { CalendarEventPanel } = await import("../../src/features/events/calendar-panel");

const eventId = "e0000000-0000-4000-8000-000000000001";
const event: CalendarEvent = {
  id: eventId,
  title: "Fall gala",
  status: "closed",
  start: "2026-09-17T17:00",
  end: "2026-09-17T22:00",
  clientName: "Juniper & Co.",
  venueName: null,
  guestCount: 120,
  salespersonName: "Sam",
  staffCount: 0,
  salespersonId: null,
  leadId: null,
  proposal: null,
  beoId: null,
  eventType: "",
  venueId: null,
  staffIds: [],
};
const show = (shown: CalendarEvent = event) =>
  render(
    <MemoryRouter>
      <CalendarEventPanel event={shown} onClose={() => {}} />
    </MemoryRouter>,
  );

describe("the calendar's side panel (FLOW-409)", () => {
  beforeEach(() => {
    allowed = new Set<Action>(["events.read", "beos.read", "proposals.read"]);
  });

  it("opens the event, the proposal and the BEO when they exist", () => {
    show({ ...event, proposal: { id: "p0000000-0000-4000-8000-000000000001", title: "Gala proposal" }, beoId: "b0000000-0000-4000-8000-000000000001" });
    expect(screen.getByRole("link", { name: "Open event" })).toHaveAttribute("href", `/events/${eventId}`);
    expect(screen.getByRole("link", { name: "Open Proposal" })).toHaveAttribute("href", `/events/${eventId}?proposal=p0000000-0000-4000-8000-000000000001`);
    expect(screen.getByRole("link", { name: "Open BEO" })).toHaveAttribute("href", `/events/${eventId}/beo/b0000000-0000-4000-8000-000000000001`);
  });

  it("leads to the event's Proposal and BEO cards for those who may create them (AC2)", () => {
    allowed = new Set<Action>(["events.read", "events.write", "beos.read", "proposals.read", "proposals.write"]);
    show();
    expect(screen.getByRole("link", { name: "Create proposal" })).toHaveAttribute("href", `/events/${eventId}?tab=proposal`);
    expect(screen.getByRole("link", { name: "Open BEO" })).toHaveAttribute("href", `/events/${eventId}?tab=beo`);
  });

  it("shows read-only users why there is nothing to open (AC2)", () => {
    show();
    expect(screen.getByRole("button", { name: "No proposal yet" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "No BEO yet" })).toBeDisabled();
  });

  it("leaves Open BEO out for a role without beos.read (AC3), and proposals without proposals.read", () => {
    allowed = new Set<Action>(["events.read", "events.write"]);
    show({ ...event, beoId: "b0000000-0000-4000-8000-000000000001" });
    expect(screen.getByRole("link", { name: "Open event" })).toBeInTheDocument();
    expect(screen.queryByText(/BEO/)).not.toBeInTheDocument();
    expect(screen.queryByText(/proposal/i)).not.toBeInTheDocument();
  });
});

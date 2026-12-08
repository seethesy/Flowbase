import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { SheetEvent, StaffingSheet as Sheet } from "../../shared/schedule";
import { autoGrowHeight } from "../../src/components/shared/auto-grow-textarea";
import { TestAuth } from "../auth-provider";

// FLOW-663: the staffing sheet's read-only View; FLOW-664: one person's shifts;
// FLOW-661: the auto-growing box's height rule. Invented names only.
const ian = { id: "a1000000-0000-4000-8000-000000000001", name: "Ian Park" };
const john = { id: "a1000000-0000-4000-8000-000000000002", name: "John Reyes" };
const role = (id: string, eventId: string, position: string, person: { assigneeId?: string; personName?: string; name?: string }, time: string) => ({
  id, eventId, position, assigneeId: person.assigneeId ?? null, personName: person.personName ?? "",
  name: person.name ?? person.personName ?? "", time, date: "2026-12-12",
});
const gala: SheetEvent = {
  id: "e1000000-0000-4000-8000-000000000001", title: "Harbor Tech holiday party", date: "2026-12-10", status: "closed",
  internal: false, phases: ["3PM–5PM Set up", "5PM–9PM Event"], notes: "Passed apps first hour, then stations.\nDress: all black.",
  roles: [
    role("r1000000-0000-4000-8000-000000000001", "e1000000-0000-4000-8000-000000000001", "Captain", { assigneeId: ian.id, name: ian.name }, "3PM–10PM"),
    role("r1000000-0000-4000-8000-000000000002", "e1000000-0000-4000-8000-000000000001", "Server", { personName: "Ian or John" }, "4PM–10PM"),
    role("r1000000-0000-4000-8000-000000000003", "e1000000-0000-4000-8000-000000000001", "Bartender", {}, "4PM–10PM"),
  ],
};
const lunch: SheetEvent = {
  id: "e1000000-0000-4000-8000-000000000002", title: "Clinic staff lunch", date: "2026-12-11", status: "closed",
  internal: false, phases: [], notes: "Two gluten-free plates.",
  roles: [role("r1000000-0000-4000-8000-000000000004", "e1000000-0000-4000-8000-000000000002", "Chef on-site", { assigneeId: john.id, name: john.name }, "10AM–1PM")],
};
const sheet: Sheet = { canEdit: true, staff: [ian, john], events: [gala, lunch], unavailable: [], usualWeeks: [] };

vi.mock("../../src/services/schedule", () => ({ scheduleApi: { sheet: async () => sheet } }));
const { StaffingSheet, personShifts } = await import("../../src/features/staff/staffing-sheet");

describe("View (FLOW-663)", () => {
  it("shows the sheet with no inputs, notes in full, and records as bubbles (AC1, AC4)", async () => {
    render(<MemoryRouter><TestAuth><StaffingSheet /></TestAuth></MemoryRouter>);
    const table = await screen.findByRole("table", { name: "Staffing sheet" });
    expect(within(table).queryAllByRole("textbox")).toEqual([]);
    expect(table.querySelectorAll("input, textarea")).toHaveLength(0);
    // Notes in full, phases as plain lines.
    expect(within(table).getByText(/Passed apps first hour/)).toHaveTextContent("Passed apps first hour, then stations. Dress: all black.");
    expect(within(table).getByText("3PM–5PM Set up").tagName).toBe("LI");
    // The event and a person linked to a user open their pages; typed people don't.
    expect(within(table).getByRole("link", { name: gala.title })).toHaveAttribute("href", `/events/${gala.id}`);
    expect(within(table).getByRole("link", { name: ian.name })).toHaveAttribute("href", `/staff/${ian.id}`);
    expect(within(table).getByText("Ian or John").closest("a")).toBeNull();
    expect(within(table).getByText("No one yet")).toHaveClass("sheet-no-one");
    expect(within(table).getByText("2 of 3 roles filled")).toBeInTheDocument();
  });
});

describe("one person's shifts (FLOW-664)", () => {
  it("keeps only the events where the person has a role, with only their roles (AC1, AC2)", () => {
    const shifts = personShifts([gala, lunch], john);
    expect(shifts.map(({ event }) => event.title)).toEqual([gala.title, lunch.title]);
    // On the gala, John's only role is the typed "Ian or John" one.
    expect(shifts[0].roles.map((item) => item.position)).toEqual(["Server"]);
  });
  it("puts two roles of one event in the same row (AC3) and counts a typed name (AC4)", () => {
    const shifts = personShifts([gala, lunch], ian);
    expect(shifts).toHaveLength(1);
    expect(shifts[0].roles.map((item) => [item.position, item.time])).toEqual([["Captain", "3PM–10PM"], ["Server", "4PM–10PM"]]);
  });
});

describe("AutoGrowTextarea's height (FLOW-661)", () => {
  it("is the text's height, never less than the row's room", () => {
    expect(autoGrowHeight(40, 120)).toBe(120);
    expect(autoGrowHeight(300.2, 120)).toBe(301);
    expect(autoGrowHeight(40, 0)).toBe(40);
  });
});

import { describe, expect, it } from "vitest";
import type { Calendar } from "../../shared/calendar";
import { toCalendarEntries } from "../../src/features/events/calendar-entries";
import { dayOfTap, dayParamForTap, dayRows, selectedCalendarDay } from "../../src/features/events/calendar-days";

// The phone month grid's day selection and day panel rows.

const event = (id: string, title: string, start: string, status: "closed" | "negotiation" | "finished" = "closed") => ({
  id,
  title,
  status,
  start,
  end: null,
  clientName: "Juniper & Co.",
  venueName: null,
  guestCount: null,
  salespersonName: null,
  staffCount: 0,
  salespersonId: null,
  leadId: null,
  proposal: null,
  beoId: null,
  eventType: "Gala",
  venueId: null,
  staffIds: [] as string[],
});
const calendar: Calendar = {
  events: [
    event("e1", "Evening gala", "2026-09-17T17:00"),
    event("e2", "Breakfast meeting with the whole planning committee", "2026-09-17T08:30", "negotiation"),
    event("e3", "Wrap party", "2026-09-17T12:00", "finished"),
    event("e4", "Other day", "2026-09-18T12:00"),
  ],
  staff: [],
  layers: {
    production: [],
    shifts: [],
    kitchen: [],
    tasks: [{ id: "t1", title: "Order linens", status: "todo", priority: "normal", due: "2026-09-17T09:00", eventId: null }],
  },
};
const grid = { from: "2026-08-30", to: "2026-10-03" };

describe("the selected day (?day=)", () => {
  it("keeps a day the grid shows, also one of the next month's greyed days", () => {
    expect(selectedCalendarDay({ param: "2026-09-17", date: "2026-09-01", today: "2026-12-11", grid })).toBe("2026-09-17");
    expect(selectedCalendarDay({ param: "2026-10-02", date: "2026-09-01", today: "2026-12-11", grid })).toBe("2026-10-02");
  });

  it("selects today by default when the month shown holds it, and nothing otherwise", () => {
    expect(selectedCalendarDay({ param: null, date: "2026-09-01", today: "2026-09-20", grid })).toBe("2026-09-20");
    expect(selectedCalendarDay({ param: null, date: "2026-09-01", today: "2026-12-11", grid })).toBeNull();
  });

  it("ignores a day outside the grid or a malformed one, and stays closed with none", () => {
    expect(selectedCalendarDay({ param: "2026-11-02", date: "2026-09-01", today: "2026-09-20", grid })).toBe("2026-09-20");
    expect(selectedCalendarDay({ param: "2026-09-31", date: "2026-09-01", today: "2026-12-11", grid })).toBeNull();
    expect(selectedCalendarDay({ param: "soon", date: "2026-09-01", today: "2026-12-11", grid })).toBeNull();
    expect(selectedCalendarDay({ param: "none", date: "2026-09-01", today: "2026-09-20", grid })).toBeNull();
  });

  it("moves the selection on another day and closes on the selected one", () => {
    expect(dayParamForTap("2026-09-18", "2026-09-17")).toBe("2026-09-18");
    expect(dayParamForTap("2026-09-17", "2026-09-17")).toBe("none");
    expect(dayParamForTap("2026-09-17", null)).toBe("2026-09-17");
  });

  it("reads the day cell a tap landed in", () => {
    const cell = { getAttribute: (name: string) => (name === "data-date" ? "2026-09-17" : null) };
    const dot = { closest: (selector: string) => (selector.includes("fc-daygrid-day") ? cell : null) };
    expect(dayOfTap(dot as unknown as EventTarget)).toBe("2026-09-17");
    expect(dayOfTap({ closest: () => null } as unknown as EventTarget)).toBeNull();
    expect(dayOfTap(null)).toBeNull();
  });
});

describe("a day's rows", () => {
  it("lists that day's entries in time order with time, full name and status or layer (AC1)", () => {
    const rows = dayRows(toCalendarEntries(calendar, new Set(["tasks"])), "2026-09-17");
    expect(rows.map((row) => row.title)).toEqual([
      "Breakfast meeting with the whole planning committee",
      "Task: Order linens",
      "Wrap party",
      "Evening gala",
    ]);
    expect(rows.map((row) => row.when)).toEqual([
      { kind: "time", time: "08:30" },
      { kind: "time", time: "09:00" },
      { kind: "time", time: "12:00" },
      { kind: "time", time: "17:00" },
    ]);
    expect(rows.map((row) => row.group ?? row.layer)).toEqual(["pending", "tasks", "done", "confirmed"]);
    expect(rows[0].path).toBe("/events/e2");
    expect(rows[1].path).toBe("/tasks/t1");
  });

  it("follows the layers: no Tasks layer, no task rows (AC5)", () => {
    const rows = dayRows(toCalendarEntries(calendar, new Set()), "2026-09-17");
    expect(rows.map((row) => row.title)).not.toContain("Task: Order linens");
    expect(rows).toHaveLength(3);
  });

  it("is empty for a day with nothing on it (AC3)", () => {
    expect(dayRows(toCalendarEntries(calendar), "2026-09-19")).toEqual([]);
  });

  it("puts all-day entries first, spans them to their exclusive end, and marks a timed entry's later day", () => {
    const entries = [
      { id: "google:a", title: "Offsite", start: "2026-09-16", end: "2026-09-18", allDay: true, extendedProps: { href: "https://calendar.google.com/a", layer: "google" } },
      { id: "late", title: "Late party", start: "2026-09-16T22:00", end: "2026-09-17T02:00", extendedProps: { path: "/events/x", eventId: "x", group: "confirmed" } },
      { id: "noon", title: "Lunch", start: "2026-09-17T12:00", extendedProps: { path: "/events/y", eventId: "y", group: "confirmed" } },
    ];
    const day = dayRows(entries, "2026-09-17");
    expect(day.map((row) => [row.title, row.when.kind])).toEqual([
      ["Offsite", "all-day"],
      ["Late party", "until"],
      ["Lunch", "time"],
    ]);
    expect(day[0]).toMatchObject({ layer: "google", href: "https://calendar.google.com/a", path: null });
    expect(dayRows(entries, "2026-09-18")).toEqual([]);
  });
});

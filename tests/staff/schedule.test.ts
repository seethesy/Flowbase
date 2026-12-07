import { describe, expect, it } from "vitest";
import {
  changeLines,
  changesByPerson,
  defaultRoleTime,
  isOff,
  matchPerson,
  roleChanges,
  roleIsFor,
  type PublishedDetail,
} from "../../shared/schedule";

// Staffing › Schedule's pure rules: a new role's default time (FLOW-617 AC4),
// the Person filter (AC5), off days (FLOW-619) and Publish's diff (FLOW-620).

describe("defaultRoleTime (FLOW-617 AC4)", () => {
  it("runs from the first phase's first time to the last phase's last time", () => {
    expect(defaultRoleTime(["7AM–10AM Early load-in", "10AM–2PM Set up", "2PM–3PM Breakdown"])).toBe("7AM–3PM");
  });
  it("reads minutes, hyphens, 'to' and lower case", () => {
    expect(defaultRoleTime(["6:30am - 9am Load", "4 to 5:45pm Strike"])).toBe("6:30AM–5:45PM");
  });
  it("fills a missing am/pm from the same phase", () => {
    expect(defaultRoleTime(["7–10AM Early load-in", "2–3PM Breakdown"])).toBe("7AM–3PM");
    // A start later on the clock than a PM end is in the morning.
    expect(defaultRoleTime(["11–2PM Lunch service"])).toBe("11AM–2PM");
  });
  it("takes a single time on its own", () => {
    expect(defaultRoleTime(["5PM Doors"])).toBe("5PM");
  });
  it("is blank with no phases or no readable time", () => {
    expect(defaultRoleTime([])).toBe("");
    expect(defaultRoleTime(["Early load-in", "Set up 2 tables"])).toBe("");
    expect(defaultRoleTime(["7AM–10AM Load", "Breakdown"])).toBe("");
  });
  it("doesn't read a number of things as a time", () => {
    expect(defaultRoleTime(["Set up 12 tables 9AM–11AM"])).toBe("9AM–11AM");
  });
});

const ian = { id: "11111111-1111-4111-8111-111111111111", name: "Ian Park" };
const john = { id: "22222222-2222-4222-8222-222222222222", name: "John Lee" };

describe("the Person filter (FLOW-617 AC3, AC5)", () => {
  it("counts a role a user fills for that user only", () => {
    expect(roleIsFor({ assigneeId: ian.id, personName: "" }, ian)).toBe(true);
    expect(roleIsFor({ assigneeId: ian.id, personName: "" }, john)).toBe(false);
  });
  it("counts a typed 'Ian or John' for both, by first or full name", () => {
    const role = { assigneeId: null, personName: "Ian or John" };
    expect(roleIsFor(role, ian)).toBe(true);
    expect(roleIsFor(role, john)).toBe(true);
    expect(roleIsFor({ assigneeId: null, personName: "Seb?" }, ian)).toBe(false);
    expect(roleIsFor({ assigneeId: null, personName: "ian park" }, ian)).toBe(true);
  });
  it("links a typed name only on an exact match", () => {
    expect(matchPerson("ian park", [ian, john])).toEqual(ian);
    expect(matchPerson("Ian", [ian, john])).toBeNull();
    expect(matchPerson("Ian or John", [ian, john])).toBeNull();
    expect(matchPerson("", [ian, john])).toBeNull();
  });
});

describe("off days (FLOW-619)", () => {
  const entries = [
    { userId: ian.id, from: "2026-12-12", to: "2026-12-14", status: "approved" as const },
    { userId: john.id, from: "2026-12-12", to: "2026-12-12", status: "pending" as const },
    { userId: john.id, from: "2026-12-20", to: "2026-12-20", status: "declined" as const },
  ];
  it("covers every day of an approved range", () => {
    expect(isOff(entries, ian.id, "2026-12-11")).toBe(false);
    expect(isOff(entries, ian.id, "2026-12-12")).toBe(true);
    expect(isOff(entries, ian.id, "2026-12-14")).toBe(true);
    expect(isOff(entries, ian.id, "2026-12-15")).toBe(false);
  });
  it("ignores pending and declined requests", () => {
    expect(isOff(entries, john.id, "2026-12-12")).toBe(false);
    expect(isOff(entries, john.id, "2026-12-20")).toBe(false);
  });
});

describe("Publish's diff (FLOW-620)", () => {
  const detail = (time: string): PublishedDetail => ({ date: "2026-12-12", position: "Server", time, eventTitle: "Fall gala" });
  it("is a new shift for the person assigned since", () => {
    expect(roleChanges(null, { userId: ian.id, detail: detail("4PM–11PM") }))
      .toEqual([[ian.id, { kind: "new", detail: detail("4PM–11PM") }]]);
  });
  it("is nothing when nothing changed", () => {
    expect(roleChanges({ userId: ian.id, detail: detail("4PM") }, { userId: ian.id, detail: detail("4PM") })).toEqual([]);
    expect(roleChanges(null, null)).toEqual([]);
  });
  it("is a change for the same person with a new time", () => {
    expect(roleChanges({ userId: ian.id, detail: detail("4PM") }, { userId: ian.id, detail: detail("5PM") }))
      .toEqual([[ian.id, { kind: "changed", detail: detail("5PM"), before: detail("4PM") }]]);
  });
  it("is a removal for the old person and a new shift for the new one", () => {
    const changes = changesByPerson([{ published: { userId: ian.id, detail: detail("4PM") }, current: { userId: john.id, detail: detail("4PM") } }]);
    expect(changes.get(ian.id)).toEqual([{ kind: "removed", detail: detail("4PM") }]);
    expect(changes.get(john.id)).toEqual([{ kind: "new", detail: detail("4PM") }]);
  });
  it("lists each change as a line", () => {
    expect(changeLines([{ kind: "new", detail: detail("4PM–11PM") }, { kind: "removed", detail: detail("") }]))
      .toEqual(["New: Fall gala, 2026-12-12, Server, 4PM–11PM", "Removed: Fall gala, 2026-12-12, Server"]);
  });
});

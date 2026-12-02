import { beforeEach, describe, expect, it } from "vitest";
import { readWeekRange, weekRange, weekRangeKey, writeWeekRange } from "../../src/features/events/calendar-week";

// FLOW-439: This Week and Next Week narrow the events table.
describe("This Week and Next Week ranges (FLOW-439)", () => {
  it("are today to today + 7 and today + 8 to today + 14 (AC1)", () => {
    expect(weekRange("this-week", "2026-12-02")).toEqual({ from: "2026-12-02", to: "2026-12-09" });
    expect(weekRange("next-week", "2026-12-02")).toEqual({ from: "2026-12-10", to: "2026-12-16" });
  });

  it("run across a month and a year end", () => {
    expect(weekRange("this-week", "2026-12-28")).toEqual({ from: "2026-12-28", to: "2027-01-04" });
    expect(weekRange("next-week", "2026-12-28")).toEqual({ from: "2027-01-05", to: "2027-01-11" });
    expect(weekRange("next-week", "2027-02-25")).toEqual({ from: "2027-03-05", to: "2027-03-11" });
  });
});

describe("the remembered week button (FLOW-439)", () => {
  beforeEach(() => localStorage.clear());

  it("is kept per person", () => {
    writeWeekRange("user-a", "next-week");
    expect(readWeekRange("user-a")).toBe("next-week");
    expect(readWeekRange("user-b")).toBeNull();
    writeWeekRange("user-a", null);
    expect(readWeekRange("user-a")).toBeNull();
  });

  it("ignores a stored value that isn't a button", () => {
    localStorage.setItem(weekRangeKey("user-a"), "last-week");
    expect(readWeekRange("user-a")).toBeNull();
  });
});

import { useEffect, useState } from "react";
import { addLocalDays } from "../../../shared/time";

// The events table's This Week and Next Week buttons (FLOW-439). This Week is
// today through today + 7 days, Next Week today + 8 through today + 14, as New
// York dates. The choice is remembered per person on this device.
export type WeekRange = "this-week" | "next-week";
export const weekRanges: readonly WeekRange[] = ["this-week", "next-week"];

export function weekRange(which: WeekRange, today: string) {
  return which === "this-week"
    ? { from: today, to: addLocalDays(today, 7) }
    : { from: addLocalDays(today, 8), to: addLocalDays(today, 14) };
}

export const weekRangeKey = (userId: string) => `flowbase.calendar.week-range.${userId}`;

// The stored choice, or none when there is none (or storage is blocked).
export function readWeekRange(userId: string): WeekRange | null {
  try {
    const stored = localStorage.getItem(weekRangeKey(userId));
    return (weekRanges as readonly string[]).includes(stored ?? "") ? (stored as WeekRange) : null;
  } catch {
    return null;
  }
}

export function writeWeekRange(userId: string, value: WeekRange | null) {
  try {
    if (value) localStorage.setItem(weekRangeKey(userId), value);
    else localStorage.removeItem(weekRangeKey(userId));
  } catch {
    // Storage full or blocked: the choice lasts until the page reloads.
  }
}

// The viewer's week button, and a toggle: pressing the one that is on turns it
// off, so the table follows the calendar's range again.
export function useWeekRange(userId: string): [WeekRange | null, (which: WeekRange) => void] {
  const [value, setValue] = useState(() => readWeekRange(userId));
  useEffect(() => setValue(readWeekRange(userId)), [userId]);
  return [
    value,
    (which) => {
      const next = value === which ? null : which;
      setValue(next);
      writeWeekRange(userId, next);
    },
  ];
}

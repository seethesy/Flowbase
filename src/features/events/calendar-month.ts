import { useCallback, useRef, useState } from "react";
import type { CalendarView } from "./calendar-entries";

// The month grid's 4:3 day cells (FLOW-613; square before, FLOW-412). The grid
// takes its block's full width and calendar.css makes each day cell three
// quarters as tall as a column is wide; this measures the width to say how
// many entries fit in a cell before "+N more". Week view keeps its taller time
// grid and Day view is unchanged: neither limits entries. Below SMALL_CELL (a
// phone), month entries collapse to dots and the link to "+N".

// Width : height of a month day cell.
export const MONTH_CELL_RATIO = 4 / 3;
// A day cell's day number, one entry line and the "+N more" line, in pixels.
const DAY_NUMBER = 26;
const ENTRY_LINE = 21;
const MORE_LINE = 18;
export const SMALL_CELL = 64;

// A month cell's height for a column `width` pixels wide.
export const monthCellHeight = (width: number) => width / MONTH_CELL_RATIO;

// How many entries a cell `height` pixels tall shows before "+N more" (at
// least one: FullCalendar reads 0 as no limit).
export function entriesThatFit(height: number) {
  return Math.max(1, Math.floor((height - DAY_NUMBER - MORE_LINE) / ENTRY_LINE));
}

// FullCalendar's dayMaxEvents for a view: what fits a month cell; no limit in
// Week and Day.
export function maxEntries(view: CalendarView, width: number): number | boolean {
  if (view !== "month") return false;
  return width > 0 ? entriesThatFit(monthCellHeight(width / 7)) : true;
}

export function useMonthCells(view: CalendarView) {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element) return;
    setWidth(element.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.current.observe(element);
  }, []);
  const small = view === "month" && width > 0 && width / 7 < SMALL_CELL;
  return { ref, small, maxEvents: maxEntries(view, width) };
}

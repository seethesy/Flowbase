import { useCallback, useRef, useState } from "react";

// The month grid's square day cells (FLOW-412). The grid takes its block's full
// width and calendar.css makes each day cell as tall as a column is wide; this
// measures the width to say how many entries fit in a cell before "+N more".
// Below SMALL_CELL (a phone), entries collapse to dots and the link to "+N".

// A day cell's day number, one entry line and the "+N more" line, in pixels.
const DAY_NUMBER = 26;
const ENTRY_LINE = 21;
const MORE_LINE = 18;
export const SMALL_CELL = 64;

// How many entries a square cell of `cell` pixels shows before "+N more" (at
// least one: FullCalendar reads 0 as no limit).
export function entriesThatFit(cell: number) {
  return Math.max(1, Math.floor((cell - DAY_NUMBER - MORE_LINE) / ENTRY_LINE));
}

export function useSquareMonth(month: boolean) {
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
  const cell = width / 7;
  const small = month && width > 0 && cell < SMALL_CELL;
  return { ref, small, maxEvents: width > 0 ? entriesThatFit(cell) : true };
}

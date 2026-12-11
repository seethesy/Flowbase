import type { EventInput } from "@fullcalendar/core";
import type { CalendarLayer, CalendarStatusGroup } from "../../../shared/calendar";
import { addLocalDays } from "../../../shared/time";

const isDate = (value: string | null | undefined): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && addLocalDays(value, 0) === value;

// The phone month grid's selected day (`?day=YYYY-MM-DD`). A day the grid
// shows stays selected; `none` means the viewer closed the day panel. Without
// either, today is selected when the month shown holds it.
export const DAY_CLOSED = "none";
export function selectedCalendarDay({
  param,
  date,
  today,
  grid,
}: {
  param: string | null;
  date: string;
  today: string;
  grid: { from: string; to: string };
}): string | null {
  if (param === DAY_CLOSED) return null;
  if (isDate(param) && param >= grid.from && param <= grid.to) return param;
  return today.slice(0, 7) === date.slice(0, 7) ? today : null;
}

// What a tap on a day writes to the address: the day, or `none` when it is the
// day already selected (a second tap closes the panel).
export const dayParamForTap = (day: string, selected: string | null) => (day === selected ? DAY_CLOSED : day);

// One row of the day panel or the Schedule list: its time (or All day, or
// "until" for an entry that started on an earlier day), full name, calendar
// status or layer, and where it opens.
export type DayRow = {
  id: string;
  title: string;
  when: { kind: "time"; time: string } | { kind: "all-day" } | { kind: "until"; time: string };
  group: CalendarStatusGroup | null;
  layer: CalendarLayer | "google" | null;
  path: string | null;
  href: string | null;
  sort: string;
};

const dateOf = (value: string) => value.slice(0, 10);
const timeOf = (value: string) => (value.length >= 16 ? value.slice(11, 16) : "");

// The last day an entry covers: an all-day end, or a timed end at midnight,
// is exclusive (as FullCalendar draws it).
function lastDayOf(start: string, end: string | null, allDay: boolean): string {
  if (!end) return dateOf(start);
  const exclusive = allDay || end.length < 16 || timeOf(end) === "00:00";
  const last = exclusive ? addLocalDays(dateOf(end), -1) : dateOf(end);
  return last < dateOf(start) ? dateOf(start) : last;
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

// The entries on one New York day, all-day ones first, then by time.
export function dayRows(entries: readonly EventInput[], day: string): DayRow[] {
  const rows: DayRow[] = [];
  for (const entry of entries) {
    if (typeof entry.start !== "string") continue;
    const start = entry.start;
    const end = typeof entry.end === "string" ? entry.end : null;
    const allDay = Boolean(entry.allDay) || start.length < 16;
    if (day < dateOf(start) || day > lastDayOf(start, end, allDay)) continue;
    const props = (entry.extendedProps ?? {}) as Record<string, unknown>;
    const when: DayRow["when"] = allDay
      ? { kind: "all-day" }
      : day === dateOf(start)
        ? { kind: "time", time: timeOf(start) }
        : end && dateOf(end) === day && timeOf(end) !== "00:00"
          ? { kind: "until", time: timeOf(end) }
          : { kind: "all-day" };
    rows.push({
      id: String(entry.id ?? `${start}:${entry.title ?? ""}`),
      title: entry.title ?? "",
      when,
      group: (text(props.group) as CalendarStatusGroup | null) ?? (props.eventId ? "pending" : null),
      layer: props.eventId ? null : ((text(props.layer) as DayRow["layer"]) ?? null),
      path: text(props.path),
      href: text(props.href),
      sort: when.kind === "all-day" ? "0" : `1${when.time}`,
    });
  }
  return rows.sort((a, b) => a.sort.localeCompare(b.sort) || a.title.localeCompare(b.title));
}

// The day cell a tap landed in on the month grid (its `data-date`), if any.
export function dayOfTap(target: EventTarget | null): string | null {
  const element = target as { closest?: (selector: string) => { getAttribute(name: string): string | null } | null } | null;
  const cell = typeof element?.closest === "function" ? element.closest(".fc-daygrid-day[data-date]") : null;
  const day = cell?.getAttribute("data-date") ?? null;
  return isDate(day) ? day : null;
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import type { EventClickArg, EventContentArg } from "@fullcalendar/core";
import {
  CALENDAR_ME,
  calendarFilterFromParams,
  calendarFilterToParams,
  calendarListStatuses,
  calendarGroupStatuses,
  calendarLayerLabels,
  calendarLayers,
  calendarStatusGroupLabels,
  calendarStatusGroups,
  emptyCalendarFilter,
  hasCalendarFilterParams,
  matchesCalendarFilter,
  type CalendarEvent,
  type CalendarFilter,
} from "../../../shared/calendar";
import { roles, type Role } from "../../../shared/access";
import type { FlowEvent } from "../../../shared/core-records";
import { utcToBusinessTime } from "../../../shared/time";
import { calendarApi, eventsApi } from "../../services/core";
import { roleLabel } from "../../services/users";
import { googleCalendarApi } from "../../services/google-calendar";
import type { GoogleEvent } from "../../../shared/google-calendar";
import { leadsApi } from "../../services/leads";
import { useResource } from "../../app/useResource";
import { usePagedList } from "../../app/paging";
import { usePermissions } from "../../app/permissions";
import { Button, FilterBar, ErrorText } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { T, LabelT, Plural } from "../../app/copy";
import { CalendarEventPanel } from "./calendar-panel";
import { calendarRange, toCalendarEntries, type CalendarView } from "./calendar-entries";
import { useSquareMonth } from "./calendar-square";
import { useEntryTooltip } from "./calendar-tooltip";
import { useWeekRange, weekRange, type WeekRange } from "./calendar-week";
import { EventTable } from "./event-list";
import { EventsHeading } from "./events-heading";
import { NewEventButton } from "./new-event";
import { LayoutItem, LayoutRow } from "../../app/live-edit/layout-row";
import { filterCount, type FilterState } from "../../components/filter-row";
import "./calendar.css";

// The Events screen's Overview tab (FLOW-294; FLOW-265, FLOW-63, ADR-19). Only
// events at Negotiation or later (the API leaves out the rest). Confirmed events
// (Closed, Preparation, Finished) are filled chips in the status color; pending
// ones (Negotiation, Closing) are a colored dot before the time and name. Month,
// Week and Day on FullCalendar's free day and time grids. Below the calendar,
// the events table lists the events in the range it shows, with inline edits
// (FLOW-261) and selection (FLOW-260). The API sends New York wall-clock times
// and the calendar runs in UTC, so they draw unchanged in any browser time zone.
//
// Filters (FLOW-66: status, event type, owner, staff, venue and layers, each a
// searchable multi-select; OR within a filter, AND across), the view and the
// date are kept in the address, so a reload or a shared link keeps them. With
// no filter in the address the viewer's default view applies: their own saved
// one, else the Admin's default for their role, else the built-in one. The
// events table follows the same filters. Clicking an event, on the calendar or
// in the table, opens its side panel (FLOW-409). Hovering or tabbing to an entry
// shows its full name and time (FLOW-437). The month grid shows only the weeks
// holding a day of the month (FLOW-438). This Week and Next Week narrow the
// events table to the next 0–7 or 8–14 days (FLOW-439).

const fullCalendarViews: Record<CalendarView, string> = { month: "dayGridMonth", week: "timeGridWeek", day: "timeGridDay" };
// Older links used FullCalendar's view names, or the removed List view.
const viewOf = (value: string | null): CalendarView =>
  value === "week" || value === "timeGridWeek" ? "week" : value === "day" || value === "timeGridDay" ? "day" : "month";
const plugins = [dayGridPlugin, timeGridPlugin];
const eventTimeFormat = { hour: "numeric", minute: "2-digit", meridiem: "short" } as const;
const nowInNewYork = () => {
  const { date, time } = utcToBusinessTime(new Date());
  return `${date}T${time}:00`;
};
// The viewer's own Google events (FLOW-268), outlined in blue. Clicking one
// opens it in Google Calendar.
function toGoogleEntries(events: GoogleEvent[]) {
  return events.map((event) => ({
    id: `google:${event.id}`,
    title: event.title,
    start: event.start,
    end: event.end ?? undefined,
    allDay: event.allDay,
    classNames: ["calendar-layer", "calendar-google"],
    extendedProps: { href: event.htmlLink, layer: "google" },
  }));
}

// Connect, reconnect and disconnect the viewer's own Google Calendar. Hidden
// until Google sign-in is set up for Flowbase. Showing or hiding it is an option
// in the layers dropdown (FLOW-332).
function GoogleCalendarControls() {
  const status = useResource(["google-calendar"], googleCalendarApi.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const data = status.data;
  if (!data?.configured) return null;
  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      window.location.assign((await googleCalendarApi.connect()).url);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await googleCalendarApi.disconnect();
      status.reload();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="calendar-google-controls">
      {!data.connected && (
        <Button variant="outline" disabled={busy} onClick={() => void connect()}>
          <T id="calendar.google.connect">Connect Google Calendar</T>
        </Button>
      )}
      {data.connected && data.needsReconnect && (
        <Button variant="outline" disabled={busy} onClick={() => void connect()}>
          <T id="calendar.google.reconnect">Reconnect Google Calendar</T>
        </Button>
      )}
      {data.connected && (
        <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
          <T id="calendar.google.disconnect">Disconnect Google</T>
        </Button>
      )}
      {error && <span role="alert" className="error-message">{error}</span>}
    </span>
  );
}

const googleResults: Record<string, string> = {
  connected: "Google Calendar connected. Your Flowbase events are being copied to the \"Flowbase events\" calendar in Google.",
  cancelled: "Google Calendar wasn't connected.",
  failed: "Google Calendar couldn't be connected. Try again.",
};


// An event chip: time and name, in the status color (FLOW-251). A pending event
// has no fill and a dot in its status color first (FLOW-294). Layer entries draw
// as FullCalendar does.
function renderEntry(arg: EventContentArg) {
  if (!arg.event.extendedProps.eventId) return true;
  return (
    <div className="calendar-chip">
      {arg.event.extendedProps.pending && <span className="calendar-dot" aria-hidden="true" />}
      {arg.timeText && <span className="fc-event-time">{arg.timeText}</span>}
      <span className="fc-event-title">{arg.event.title}</span>
    </div>
  );
}

// A filter's options from the values in view, keeping the chosen ones (a saved
// view or a link may name one that isn't in this range).
function filterOptions(values: { value: string; label: string }[], chosen: string[]) {
  const byValue = new Map(values.filter((option) => option.value).map((option) => [option.value, option.label]));
  for (const value of chosen) if (!byValue.has(value) && value !== CALENDAR_ME) byValue.set(value, value);
  return [...byValue].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { actor, can } = usePermissions();
  const userId = actor?.userId ?? "";
  const today = utcToBusinessTime(new Date()).date;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : today;
  const view = viewOf(params.get("view"));
  const range = calendarRange(view, date);
  // Default views (FLOW-66): with no filter in the address, the calendar shows
  // the viewer's own saved view, else their role's default, else the built-in
  // one, without writing it into the address. Changing any filter then writes
  // the whole set there, so the link reproduces what is shown.
  const views = useResource(["calendar-views"], calendarApi.views);
  const explicit = hasCalendarFilterParams(params);
  const filter = explicit ? calendarFilterFromParams(params) : (views.data?.view ?? emptyCalendarFilter());
  // Layers live in state, so a check shows at once; the address follows (a URL
  // update lands a moment later and would let the box flip back first).
  const [layers, setLayers] = useState(() => new Set(calendarFilterFromParams(params).layers));
  const applied = useRef(explicit);
  useEffect(() => {
    if (applied.current || !views.data) return;
    applied.current = true;
    setLayers(new Set(views.data.view.layers));
  }, [views.data]);
  const current: CalendarFilter = { ...filter, layers: calendarLayers.filter((layer) => layers.has(layer)) };
  // My Google Calendar (FLOW-268): on by default once connected; "?gcal=0"
  // keeps it off.
  const googleResult = params.get("google") ?? "";
  const [googleOn, setGoogleOn] = useState(() => googleResult === "connected" || params.get("gcal") !== "0");
  const google = useResource(["google-calendar"], googleCalendarApi.status);
  const googleConnected = Boolean(google.data?.connected && !google.data.needsReconnect);
  const set = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  const setFilter = (key: Exclude<keyof CalendarFilter, "layers">, values: string[]) =>
    set({ ...calendarFilterToParams(current), [key]: values.join(",") });
  // FLOW-586: Clear empties the filters (layers stay), written to the address
  // so the saved default view doesn't come back.
  const filterKeys = ["status", "type", "owner", "staff", "venue"] as const;
  const filters: FilterState = {
    value: Object.fromEntries(filterKeys.map((key) => [key, filter[key]])),
    empty: Object.fromEntries(filterKeys.map((key) => [key, []])),
    apply: (value) => set(calendarFilterToParams({
      ...current,
      ...Object.fromEntries(filterKeys.map((key) => [key, Array.isArray(value[key]) ? (value[key] as string[]) : []])),
    } as CalendarFilter)),
  };
  // The layers dropdown (FLOW-332): the calendar layers, and My Google Calendar
  // when it is connected. Google keeps its own "?gcal=0" switch.
  const chooseLayers = (chosen: string[]) => {
    const next = new Set(calendarLayers.filter((layer) => chosen.includes(layer)));
    setLayers(next);
    const gcal: Record<string, string> = googleConnected ? { gcal: chosen.includes("google") ? "" : "0", google: "" } : {};
    if (googleConnected) setGoogleOn(chosen.includes("google"));
    set({ ...calendarFilterToParams({ ...current, layers: [...next] }), ...gcal });
  };

  const [viewMessage, setViewMessage] = useState("");
  const [viewError, setViewError] = useState("");
  const saveView = async (save: () => Promise<unknown>, message: string) => {
    setViewError("");
    setViewMessage("");
    try {
      await save();
      views.reload();
      setViewMessage(message);
    } catch (cause) {
      setViewError((cause as Error).message);
    }
  };

  const grid = range.fetch;
  const calendar = useResource(["calendar", grid.from, grid.to], () => calendarApi.get(grid.from, grid.to), {
    keepPrevious: true,
  });
  // Owners: whoever may hold an event (when the viewer may list them), and the
  // owners of the events in view.
  const people = useResource(["lead-owners"], leadsApi.owners, { enabled: can("leads.read"), reference: true });
  const owners = useMemo(() => {
    const byId = new Map((people.data ?? []).map((person) => [person.id, person.name]));
    for (const event of calendar.data?.events ?? [])
      if (event.salespersonId && event.salespersonName && !byId.has(event.salespersonId))
        byId.set(event.salespersonId, event.salespersonName);
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [people.data, calendar.data]);
  const events = calendar.data?.events ?? [];
  const shown = events.filter((event) => matchesCalendarFilter(event, filter, userId));
  const googleShown = googleOn && googleConnected;
  const googleEvents = useResource(
    ["google-calendar", "events", grid.from, grid.to],
    () => googleCalendarApi.events(grid.from, grid.to),
    { enabled: googleShown, keepPrevious: true },
  );
  const chosenLayers = [...calendarLayers.filter((layer) => layers.has(layer)), ...(googleShown ? ["google"] : [])];
  const entries = [
    ...(calendar.data ? toCalendarEntries({ ...calendar.data, events: shown }, layers) : []),
    ...(googleShown && googleEvents.data ? toGoogleEntries(googleEvents.data.events) : []),
  ];
  // The side panel (FLOW-409): an event on the calendar, or a row of the table
  // (loaded on its own when the calendar doesn't have it, e.g. a Lost event).
  const [selected, setSelected] = useState<string | null>(null);
  const inView = events.find((event) => event.id === selected);
  const fetched = useResource(["calendar", "event", selected ?? ""], () => calendarApi.event(selected ?? ""), {
    enabled: Boolean(selected) && !inView,
  });
  const panelEvent: CalendarEvent | undefined = inView ?? (fetched.data?.id === selected ? fetched.data : undefined);

  const meOption = { value: CALENDAR_ME, label: <T id="calendar.calendar-page.me">Me</T>, text: "Me" };
  const typeOptions = filterOptions(events.map((event) => ({ value: event.eventType, label: event.eventType })), filter.type);
  const venueOptions = filterOptions(
    events.map((event) => ({ value: event.venueId ?? "", label: event.venueName ?? "" })),
    filter.venue,
  );
  const staffOptions = filterOptions(
    (calendar.data?.staff ?? []).map((person) => ({ value: person.id, label: person.name })),
    filter.staff,
  );

  // The month grid's square day cells (FLOW-412).
  const square = useSquareMonth(view === "month");
  const tooltip = useEntryTooltip();
  // This Week / Next Week (FLOW-439): while one is on, the table lists its days
  // instead of the calendar's.
  const [week, toggleWeek] = useWeekRange(userId);
  const tableRange = week ? weekRange(week, today) : range.table;

  // The calendar follows the address.
  const calendarRef = useRef<FullCalendar>(null);
  useEffect(() => {
    const api = calendarRef.current?.getApi();
    if (!api) return;
    if (api.view.type !== fullCalendarViews[view]) api.changeView(fullCalendarViews[view], date);
    else api.gotoDate(date);
  }, [date, view]);
  const open = (click: EventClickArg) => {
    click.jsEvent.preventDefault();
    const eventId = click.event.extendedProps.eventId as string | undefined;
    const href = click.event.extendedProps.href as string | null | undefined;
    if (eventId) setSelected(eventId);
    else if (click.event.extendedProps.layer === "google") {
      if (href) window.open(href, "_blank", "noopener");
    } else navigate(String(click.event.extendedProps.path));
  };
  const roleDefaults = views.data?.roles ?? null;
  const viewControls = (
      <div className="calendar-views" data-testid="calendar-views">
        <Button variant="ghost" onClick={() => void saveView(() => calendarApi.saveMine(current), "Saved as your default view.")}>
          <T id="calendar.calendar-page.save-my-view">Save as my default view</T>
        </Button>
        {views.data?.source === "mine" && (
          <Button variant="ghost" onClick={() => void saveView(() => calendarApi.saveMine(null), "Your saved view is cleared.")}>
            <T id="calendar.calendar-page.clear-my-view">Clear my view</T>
          </Button>
        )}
        {roleDefaults && (
          <Dropdown
            variant="filter"
            aria-label="Save as role default"
            data-testid="calendar-role-default"
            value=""
            placeholder={<T id="calendar.calendar-page.save-role-default">Save as default for a role…</T>}
            options={roles.map((role) => ({
              value: role,
              label: (
                <>
                  {roleLabel(role)}
                  {roleDefaults[role] && <small> <T id="calendar.calendar-page.role-has-default">(has a default)</T></small>}
                </>
              ),
              text: roleLabel(role),
            }))}
            onValueChange={(role) => {
              if (!role) return;
              void saveView(() => calendarApi.saveRole(role as Role, current), `Saved as the default view for ${roleLabel(role)}.`);
            }}
          />
        )}
        {viewMessage && <span role="status" className="muted">{viewMessage}</span>}
        <ErrorText message={viewError} />
      </div>
  );

  return (
    <>
      <EventsHeading tab="overview"><LayoutItem id="events-screen.calendar.new-event" name="New event"><NewEventButton /></LayoutItem></EventsHeading>
      <PageGrid pageKey="calendar.page">
      {/* FLOW-586: the filters and layers head the Calendar organizer; the
          calendar's own default views sit on the right of its filter row. */}
      <Block id="calendar" name="Calendar" h={30}>
      <FilterBar table="events.event-table" actionsOf="calendar.page.calendar" state={filters} views={false} actions={viewControls}>
        <Dropdown
          multiple
          checkboxes
          searchable
          variant="filter"
          aria-label="Status"
          data-testid="calendar-status"
          value={filter.status}
          className={filter.status.length ? "is-filtering" : undefined}
          summary={filterCount("Status", filter.status)}
          placeholder={<T id="calendar.calendar-page.all-statuses">All statuses</T>}
          options={calendarStatusGroups.map((value) => ({
            value,
            label: <LabelT id="labels.calendar-status" value={value}>{calendarStatusGroupLabels[value]}</LabelT>,
            text: calendarStatusGroupLabels[value],
          }))}
          onValueChange={(next) => setFilter("status", next)}
        />
        <Dropdown
          multiple
          checkboxes
          searchable
          variant="filter"
          aria-label="Event type"
          data-testid="calendar-type"
          value={filter.type}
          className={filter.type.length ? "is-filtering" : undefined}
          summary={filterCount("Event type", filter.type)}
          placeholder={<T id="calendar.calendar-page.all-event-types">All event types</T>}
          options={typeOptions}
          onValueChange={(next) => setFilter("type", next)}
        />
        <Dropdown
          multiple
          checkboxes
          searchable
          variant="filter"
          aria-label="Owner"
          data-testid="calendar-owner"
          value={filter.owner}
          className={filter.owner.length ? "is-filtering" : undefined}
          summary={filterCount("Owner", filter.owner)}
          placeholder={<T id="calendar.calendar-page.all-owners">All owners</T>}
          options={[meOption, ...owners.filter((person) => person.id !== userId).map((person) => ({ value: person.id, label: person.name }))]}
          onValueChange={(next) => setFilter("owner", next)}
        />
        <Dropdown
          multiple
          checkboxes
          searchable
          variant="filter"
          aria-label="Staff"
          data-testid="calendar-staff"
          value={filter.staff}
          className={filter.staff.length ? "is-filtering" : undefined}
          summary={filterCount("Staff", filter.staff)}
          placeholder={<T id="calendar.calendar-page.all-staff">All staff</T>}
          options={[meOption, ...staffOptions.filter((person) => person.value !== userId)]}
          onValueChange={(next) => setFilter("staff", next)}
        />
        <Dropdown
          multiple
          checkboxes
          searchable
          variant="filter"
          aria-label="Venue"
          data-testid="calendar-venue"
          value={filter.venue}
          className={filter.venue.length ? "is-filtering" : undefined}
          summary={filterCount("Venue", filter.venue)}
          placeholder={<T id="calendar.calendar-page.all-venues">All venues</T>}
          options={venueOptions}
          onValueChange={(next) => setFilter("venue", next)}
        />
        <Dropdown
          multiple
          checkboxes
          searchable
          variant="filter"
          aria-label="Layers"
          data-testid="calendar-layers"
          value={chosenLayers}
          summary={
            <Plural id="calendar.calendar-page.show-layers" count={chosenLayers.length} one="Show: {count} layer" other="Show: {count} layers" />
          }
          options={[
            ...calendarLayers
              .filter((layer) => layer !== "kitchen" || (can("events.read") && can("recipes.read")))
              .map((layer) => ({
                value: layer,
                label: (
                  <span className="calendar-layer-option">
                    <span className={`calendar-swatch calendar-swatch-${layer}`} aria-hidden="true" />
                    <LabelT id="labels.calendar-layer" value={layer}>{calendarLayerLabels[layer]}</LabelT>
                  </span>
                ),
                text: calendarLayerLabels[layer],
              })),
            ...(googleConnected
              ? [{ value: "google", label: <T id="calendar.google.my-google-calendar">My Google Calendar</T>, text: "My Google Calendar" }]
              : []),
          ]}
          onValueChange={chooseLayers}
        />
        <GoogleCalendarControls />
      </FilterBar>
      {googleResults[googleResult] && (
        <p role="status" className="muted">{googleResults[googleResult]}</p>
      )}
      {googleShown && googleEvents.error && <ErrorText message={googleEvents.error} />}
      <div className="calendar-toolbar">
        {/* FLOW-432: the date controls and the view switch swap sides in live edit. */}
        <LayoutRow rowKey="calendar.toolbar">
        <LayoutItem id="calendar.toolbar.nav" name="Date navigation">
        <div className="calendar-toolbar-nav">
          <Button variant="outline" size="icon" aria-label={`Previous ${view}`} onClick={() => set({ date: range.previous })}>‹</Button>
          <Button variant="outline" onClick={() => set({ date: "" })}><T id="calendar.calendar-page.today">Today</T></Button>
          <Button variant="outline" size="icon" aria-label={`Next ${view}`} onClick={() => set({ date: range.next })}>›</Button>
          <h2>{range.title}</h2>
        </div>
        </LayoutItem>
        <LayoutItem id="calendar.toolbar.view-switch" name="Month/Week/Day">
        <div className="calendar-view-switch" role="group" aria-label="View">
          <LayoutRow rowKey="calendar.view-switch">
          <button type="button" aria-pressed={view === "month"} onClick={() => set({ view: "" })}>
            <T id="calendar.calendar-page.month">Month</T>
          </button>
          <button type="button" aria-pressed={view === "week"} onClick={() => set({ view: "week" })}>
            <T id="calendar.calendar-page.week">Week</T>
          </button>
          <button type="button" aria-pressed={view === "day"} onClick={() => set({ view: "day" })}>
            <T id="calendar.calendar-page.day">Day</T>
          </button>
          </LayoutRow>
        </div>
        </LayoutItem>
        </LayoutRow>
      </div>
      <ErrorText message={calendar.error} />
      <div
        ref={square.ref}
        className={view === "month" ? `calendar-panel calendar-month${square.small ? " calendar-month-small" : ""}` : "calendar-panel"}
      >
        <FullCalendar
          ref={calendarRef}
          plugins={plugins}
          initialView={fullCalendarViews[view]}
          initialDate={date}
          timeZone="UTC"
          now={nowInNewYork}
          headerToolbar={false}
          eventTimeFormat={eventTimeFormat}
          height="auto"
          fixedWeekCount={false}
          dayMaxEvents={view === "month" ? square.maxEvents : false}
          moreLinkContent={(arg: { num: number }) => (square.small ? `+${arg.num}` : `+${arg.num} more`)}
          events={entries}
          eventContent={renderEntry}
          eventDidMount={tooltip.didMount}
          eventWillUnmount={tooltip.willUnmount}
          eventClick={open}
        />
      </div>
      {tooltip.element}
      </Block>
      <Block id="this-week" name="This Week button" h={2}>
      <WeekButton which="this-week" on={week === "this-week"} onToggle={toggleWeek}>
        <T id="calendar.calendar-page.this-week">This Week</T>
      </WeekButton>
      </Block>
      <Block id="next-week" name="Next Week button" h={2}>
      <WeekButton which="next-week" on={week === "next-week"} onToggle={toggleWeek}>
        <T id="calendar.calendar-page.next-week">Next Week</T>
      </WeekButton>
      </Block>
      <Block id="events" name="Events" h={20}>
      <CalendarList
        from={tableRange.from}
        to={tableRange.to}
        filter={filter}
        userId={userId}
        staffOf={events}
        owners={owners}
        onOpen={(event) => setSelected(event.id)}
      />
      </Block>
      </PageGrid>
      {panelEvent && <CalendarEventPanel event={panelEvent} onClose={() => setSelected(null)} />}
      {selected && !panelEvent && fetched.error && <ErrorText message={fetched.error} />}
    </>
  );
}

// A toggle for the events table's range (FLOW-439): pressed while on.
function WeekButton({
  which,
  on,
  onToggle,
  children,
}: {
  which: WeekRange;
  on: boolean;
  onToggle: (which: WeekRange) => void;
  children: ReactNode;
}) {
  return (
    <div className="calendar-week-button" data-testid={`calendar-${which}`}>
      <Button variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => onToggle(which)}>
        {children}
      </Button>
    </div>
  );
}

// The events table below the calendar (FLOW-294): the events in the range the
// calendar shows, as FLOW-265's List view had them, in a fixed-height scroll with
// a sticky header. It follows the calendar's filters (FLOW-66); the Staff filter
// reads who works each event from the calendar's events, so it matches only
// those (never a Lost event). A row opens the side panel (FLOW-409).
function CalendarList({
  from,
  to,
  filter,
  userId,
  staffOf,
  owners,
  onOpen,
}: {
  from: string;
  to: string;
  filter: CalendarFilter;
  userId: string;
  staffOf: CalendarEvent[];
  owners: { id: string; name: string }[];
  onOpen: (event: FlowEvent) => void;
}) {
  // A calendar status filters by the pipeline statuses it groups (FLOW-354).
  const statuses = filter.status.length
    ? filter.status.flatMap((group) => [...calendarGroupStatuses[group]])
    : [...calendarListStatuses];
  const list = usePagedList(["events", "calendar-list", from, to, statuses.join(",")], (cursor) =>
    eventsApi.list({ from, to, statuses, heading: "events" }, cursor),
  );
  const staffIds = new Map(staffOf.map((event) => [event.id, event.staffIds]));
  const rows = (list.data ?? []).filter((event) =>
    matchesCalendarFilter(
      {
        status: event.status,
        eventType: event.eventType,
        salespersonId: event.assignedSalespersonId,
        venueId: event.venue?.id ?? null,
        staffIds: staffIds.get(event.id) ?? [],
      },
      filter,
      userId,
    ),
  );
  // FLOW-373: read-only; a row opens the side panel, and from it the event.
  return (
    <div className="calendar-events-table">
      <EventTable
        variant="calendar"
        events={rows}
        error={list.error}
        owners={owners}
        exportName="events"
        onOpen={onOpen}
        paging={list}
      />
    </div>
  );
}

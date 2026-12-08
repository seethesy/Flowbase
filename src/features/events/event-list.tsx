import { usePermissions } from "../../app/permissions";
import { useUnsentCheck } from "./unsent-check";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { type ColumnDef } from "@tanstack/react-table";
import { eventStatusLabels, eventStatusSchema, type EventInput, type FlowEvent } from "../../../shared/core-records";
import { allPages, clientsApi, eventsApi, venuesApi } from "../../services/core";
import { useResource } from "../../app/useResource";
import { DataTable, DateTimeCell, dateTimeSortKey, RecordBubble, type TablePaging, type TableSearch, type TableSelection, ErrorText } from "../../components/shared";
import { date, time } from "./event-format";
import { calendarWhen, calendarWhenParts } from "./calendar-entries";
import { LabelT, T } from "../../app/copy";
import { calendarStatusGroup, calendarStatusGroupLabels } from "../../../shared/calendar";
import { StatusPill, StatusSelect } from "../../components/ui/status-pill";
import { mayOverrideStatus } from "../../../shared/policy";
import { formatBusinessDate } from "../../../shared/time";
import { confirmArchive, confirmLost } from "./record-confirm";
import { Button } from "../../components/ui/button";
import { Archive } from "lucide-react";

// The shared events table (FLOW-25/265), with inline field saves. Events ›
// Overview lists it under the calendar; the old events list page is gone
// (FLOW-349).

export const statusLabels = eventStatusLabels;

// A record with no date yet (FLOW-375: a lead that gave none) says so.
export const when = (event: FlowEvent) =>
  event.dateTbd ? "No date yet" : `${date(event.date)}, ${time(event.startTime)}${event.endTime ? `–${time(event.endTime)}` : ""}`;

// One or more of an event's fields saved from a table cell or a bulk action:
// the rest is read back first, so the save never undoes someone else's change.
type EventFieldChange = Partial<Pick<EventInput, "title" | "date" | "startTime" | "endTime" | "guestCount" | "clientId" | "venueId" | "assignedSalespersonId">>;

export async function saveEventFields(eventId: string, change: EventFieldChange) {
  const current = await eventsApi.get(eventId);
  await eventsApi.update(eventId, {
    title: current.title, date: current.date, startTime: current.startTime,
    endTime: current.endTime, clientId: current.client?.id ?? null, pocContactId: current.pocContactId,
    venueId: current.venue?.id ?? null, address: current.address,
    eventType: current.eventType, serviceType: current.serviceType,
    foodServiceStyle: current.foodServiceStyle, guestCount: current.guestCount,
    servingsCount: current.servingsCount, assignedSalespersonId: current.assignedSalespersonId,
    dressCode: current.dressCode, arrivalTime: current.arrivalTime,
    status: current.status, updatedAt: current.updatedAt,
    ...(change.clientId !== undefined && change.clientId !== (current.client?.id ?? null) && { pocContactId: null }),
    ...(change.venueId && change.venueId !== current.venue?.id && { address: "" }),
    ...change,
  });
}

const eventBubble = (event: FlowEvent) => <RecordBubble kind="event" id={event.id}>{event.title}</RecordBubble>;
const clientBubble = (event: FlowEvent) => event.client ? <RecordBubble kind="client" id={event.client.id}>{event.client.name}</RecordBubble> : "—";
const venueBubble = (event: FlowEvent) => event.venue ? <RecordBubble kind="venue" id={event.venue.id}>{event.venue.name}</RecordBubble> : "—";

export function EventTable({
  events,
  error,
  exportName,
  exportAll,
  selection,
  onSaved,
  variant = "list",
  owners = [],
  paging,
  allRows,
  search,
}: {
  events: FlowEvent[];
  error?: string;
  // The Calendar tab's List view (FLOW-265): Status first, the date and time in
  // one column, and the owner.
  variant?: "list" | "calendar";
  // The people an event can be assigned to, for the Owner column.
  owners?: { id: string; name: string }[];
  // FLOW-260: selection and bulk delete, on the events list.
  selection?: TableSelection<FlowEvent>;
  exportName?: string;
  // Every matching event when the list is paged (FLOW-216).
  exportAll?: (onProgress: (rows: number) => void) => Promise<FlowEvent[]>;
  onSaved?: () => void;
  // An API-paged list (FLOW-424): the pager fetches more in place of Load more.
  paging?: TablePaging;
  // On a record page (a client's or venue's events): every row, no pager (FLOW-424 A1).
  allRows?: boolean;
  // FLOW-703: a paged list's Search box, sent to GET /api/events as `search`.
  search?: TableSearch;
}) {
  const navigate = useNavigate();
  const { actor, can } = usePermissions();
  const [statusError, setStatusError] = useState("");
  const unsent = useUnsentCheck();
  const clientOptions = useResource(["clients", "event-table-options"], () => allPages((cursor) => clientsApi.list({}, cursor)), { reference: true });
  const venueOptions = useResource(["venues", "event-table-options"], () => allPages((cursor) => venuesApi.list({}, cursor)), { reference: true });
  const edit = async (event: FlowEvent, change: EventFieldChange) => {
    await saveEventFields(event.id, change);
    onSaved?.();
  };
  if (error) return <ErrorText message={error} />;
  // FLOW-667: an Archive button per row, left out until the Admin adds the
  // column from live edit's Columns list. It asks first; the archived row
  // leaves the list (restore it from the event page or Settings › History).
  const archiveColumn: ColumnDef<FlowEvent, unknown> = {
    id: "archive",
    header: "Archive",
    enableSorting: false,
    cell: ({ row }) => can("events.write") && !row.original.archivedAt ? (
      <span data-row-control onClick={(event) => event.stopPropagation()}>
        <Button variant="ghost" aria-label={`Archive ${row.original.title}`}
          onClick={async () => {
            if (!(await confirmArchive(row.original.title))) return;
            setStatusError("");
            try { await eventsApi.setArchived(row.original.id, true); onSaved?.(); }
            catch (cause) { setStatusError((cause as Error).message); }
          }}>
          <Archive size={14} /><T id="events.event-table.archive">Archive</T>
        </Button>
      </span>
    ) : null,
    meta: { defaultHidden: true, exportable: false, opensRecord: true },
  };
  const listColumns: ColumnDef<FlowEvent, unknown>[] = [
    // FLOW-369: with no Open column the name opens the record; rename it there.
    // FLOW-662: the name is the event's record bubble.
    { accessorKey: "title", header: "Event", cell: ({ row }) => eventBubble(row.original), meta: { opensRecord: true } },
    // FLOW-296: the date with the start time beneath it, sorted by both and
    // edited together.
    { id: "date", header: "Date", accessorFn: (row) => dateTimeSortKey(row.date, row.startTime),
      cell: ({ row }) => <DateTimeCell date={row.original.date} time={row.original.startTime} />,
      meta: { edit: "datetime", canEdit: () => can("events.write"), editValue: (row) => dateTimeSortKey(row.date, row.startTime),
        csv: (row) => `${formatBusinessDate(row.date)}, ${time(row.startTime)}`,
        onEdit: (row, value) => {
          const [date, startTime] = value.split("T");
          if (!date || !startTime) return Promise.reject(new Error("An event needs a date and a start time."));
          return edit(row, { date, startTime });
        } } },
    // FLOW-749: shown as 6:00 PM, like the start time, not 18:00.
    { accessorKey: "endTime", header: "End", cell: ({ row }) => row.original.endTime ? time(row.original.endTime) : "—", meta: { field: { source: "events", key: "endsAt" }, edit: "time", canEdit: () => can("events.write"), onEdit: (row, value) => edit(row, { endTime: value || null }) } },
    {
      id: "client",
      header: "Client",
      accessorFn: (event) => event.client?.name ?? "—",
      // FLOW-662: a bubble for whoever can't edit it here.
      cell: ({ row }) => clientBubble(row.original),
      meta: { field: { source: "events", key: "client" }, edit: "select", canEdit: () => can("events.write"), editValue: (row) => row.client?.id ?? "",
        editOptions: (clientOptions.data ?? []).map((row) => ({ value: row.id, label: row.name })),
        onEdit: (row, value) => edit(row, { clientId: value }) },
    },
    {
      id: "venue",
      header: "Venue",
      accessorFn: (event) => event.venue?.name ?? event.address,
      cell: ({ row }) => row.original.venue ? venueBubble(row.original) : row.original.address || "—",
      meta: { field: { source: "events", key: "venue" }, edit: "select", canEdit: () => can("events.write"), editValue: (row) => row.venue?.id ?? "",
        editOptions: [{ value: "", label: "None" }, ...(venueOptions.data ?? []).map((row) => ({ value: row.id, label: row.name }))],
        onEdit: (row, value) => edit(row, { venueId: value || null }) },
    },
    {
      id: "guests",
      header: "Guests",
      accessorFn: (event) => event.guestCount ?? "",
      meta: { field: { source: "events", key: "guestCount" }, edit: "number", canEdit: () => can("events.write"), onEdit: (row, value) => edit(row, { guestCount: value ? Number(value) : null }) },
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (event) => statusLabels[event.status],
      // FLOW-275: the status pill dropdown, for whoever may change it by hand
      // (Admin or the event's salesperson, as on the event page).
      cell: ({ row }) => actor && mayOverrideStatus(actor, row.original)
        ? <StatusSelect label={`Status for ${row.original.title}`} value={row.original.status} includeEventStages
          options={eventStatusSchema.options}
          onChange={async (value) => {
            const status = eventStatusSchema.parse(value);
            // FLOW-667: Lost asks to confirm, with an optional reason.
            const reason = status === "lost" ? await confirmLost({ name: row.original.title }) : "";
            if (reason === null) return;
            // FLOW-395: asks first when the proposal isn't sent or signed.
            // FLOW-418: Closing asks for an optional payment method.
            await unsent.check(row.original.id, status, async ({ paymentMethod }) => {
              try { await eventsApi.setStatus(row.original.id, { status, reason, paymentMethod }); onSaved?.(); }
              catch (cause) { setStatusError((cause as Error).message); }
            });
          }} />
        : <StatusPill status={row.original.status} />,
    },
    archiveColumn,
  ];
  const ownerName = (event: FlowEvent) =>
    owners.find((owner) => owner.id === event.assignedSalespersonId)?.name ?? "—";
  // FLOW-662: the salesperson's bubble opens their staff page.
  const ownerBubble = (event: FlowEvent) => {
    const owner = owners.find((person) => person.id === event.assignedSalespersonId);
    return owner ? <RecordBubble kind="person" id={owner.id}>{owner.name}</RecordBubble> : "—";
  };
  // Events › Calendar's upcoming events (FLOW-373): read-only (edits happen on
  // the event page), Status as the calendar's plain status, then Date & Time,
  // Event Type, the event, client, Address, guests and owner.
  const calendarStatus = (event: FlowEvent) => calendarStatusGroup(event.status);
  const columns: ColumnDef<FlowEvent, unknown>[] = variant === "list" ? listColumns : [
    {
      id: "status",
      header: "Status",
      accessorFn: (event) => { const group = calendarStatus(event); return group ? calendarStatusGroupLabels[group] : ""; },
      cell: ({ row }) => {
        const group = calendarStatus(row.original);
        return group ? <span className={`status-pill status-pill--calendar-${group}`}>
          <LabelT id="labels.calendar-status" value={group}>{calendarStatusGroupLabels[group]}</LabelT>
        </span> : null;
      },
    },
    {
      id: "when",
      header: "Date & Time",
      accessorFn: (event) => event.startsAt,
      cell: ({ row }) => {
        const parts = calendarWhenParts({ start: `${row.original.date}T${row.original.startTime}` });
        return <DateTimeCell date={parts.date} time={parts.time} />;
      },
      meta: { csv: (row) => calendarWhen({ start: `${row.date}T${row.startTime}` }) },
    },
    { id: "eventType", header: "Event Type", accessorFn: (event) => event.eventType || "—", meta: { field: { source: "events", key: "eventType" } } },
    // FLOW-662: the event, its client, venue and salesperson are record bubbles;
    // a click elsewhere on the row still opens the event (FLOW-614).
    { accessorKey: "title", header: "Event", cell: ({ row }) => eventBubble(row.original) },
    { id: "client", header: "Client", accessorFn: (event) => event.client?.name ?? "—", cell: ({ row }) => clientBubble(row.original),
      meta: { field: { source: "events", key: "client" } } },
    // FLOW-722: Venue only, its bubble (FLOW-662) or the address when there is
    // no venue; the address shows on hover.
    { id: "venue", header: "Venue", accessorFn: (event) => event.venue?.name || event.address || "—",
      cell: ({ row }) => <span className="calendar-venue" title={row.original.address || undefined}>
        {row.original.venue ? venueBubble(row.original) : row.original.address || "—"}
      </span>,
      meta: { field: { source: "events", key: "venue" } } },
    // Guests keeps its width so the number is never cut.
    { id: "guests", header: "Guests", accessorFn: (event) => event.guestCount ?? "", meta: { field: { source: "events", key: "guestCount" }, width: 80, numeric: true } },
    { id: "owner", header: "Owner", accessorFn: ownerName, cell: ({ row }) => ownerBubble(row.original), meta: { field: { source: "events", key: "assignedSalespersonId" } } },
    archiveColumn,
  ];
  return (
    <>
    {statusError && <p role="alert" className="table-edit-error">{statusError}</p>}
    {unsent.alert}
    <DataTable copyKey="events.event-table"
      data={events}
      columns={columns}
      /* FLOW-614: the calendar's rows are links to the event page (a new tab on
         Ctrl or middle-click); the events list keeps its Ctrl-click selection. */
      {...(variant === "calendar"
        ? { rowHref: (event: FlowEvent) => `/events/${event.id}` }
        : { onRow: (event: FlowEvent) => navigate(`/events/${event.id}`) })}
      label={<T id="events.event-table.events">events</T>}
      exportName={exportName}
      exportAll={exportAll}
      selection={selection}
      paging={paging}
      allRows={allRows}
      search={search}
    />
    </>
  );
}

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { seesAllShifts, type ShiftRow } from "../../../shared/schedule";
import { addLocalDays, formatBusinessInstant, utcToBusinessTime } from "../../../shared/time";
import { T, useCopy } from "../../app/copy";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { DataTable, ErrorText, FilterBar, FormField, LoadingSkeleton, PageHeader, Section } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { RoundCheck } from "../../components/ui/round-check";
import { StatusPill } from "../../components/ui/status-pill";
import { scheduleApi } from "../../services/schedule";
import { PinnedNoteBlock } from "../notes/notes-pages";
// The task tables' row colors (FLOW-345).
import "../tasks/tasks.css";
import "./schedule.css";
import { LayoutItem } from "../../app/live-edit/layout-row";

// Staffing › Schedule (FLOW-410): My shifts for everyone, All shifts for Admin
// and Sales Manager (A1), and the pinned Notes card (FLOW-355). Rows are
// read-only: a row opens the event's Staff section, where assignments change.

const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T12:00:00Z`));
const today = () => utcToBusinessTime(new Date()).date;
// Today's shifts and past ones get the task tables' row colors (FLOW-345).
const rowState = (shift: ShiftRow, now: string) => (shift.date === now ? "today" : shift.date < now ? "done" : undefined);

function shiftColumns(withStaff: boolean): ColumnDef<ShiftRow, unknown>[] {
  return [
    { id: "date", header: "Date", accessorFn: (shift) => shift.date, cell: ({ row }) => dateLabel(row.original.date),
      meta: { csv: (shift) => shift.date } },
    { id: "event", header: "Event", accessorFn: (shift) => shift.eventName },
    ...(withStaff
      ? [{ id: "staff", header: "Staff", accessorFn: (shift: ShiftRow) => shift.assigneeName ?? "Open",
          cell: ({ row }: { row: { original: ShiftRow } }) => row.original.assigneeId
            ? row.original.assigneeName || "—"
            : <span className="shift-open"><T id="schedule.shift.open">Open</T></span> } as ColumnDef<ShiftRow, unknown>]
      : []),
    { id: "position", header: "Position", accessorFn: (shift) => shift.position },
    { id: "start", header: "Start", accessorFn: (shift) => shift.startsAt, cell: ({ row }) => formatBusinessInstant(row.original.startsAt),
      meta: { csv: (shift) => formatBusinessInstant(shift.startsAt) } },
    { id: "end", header: "End", accessorFn: (shift) => shift.endsAt, cell: ({ row }) => formatBusinessInstant(row.original.endsAt),
      meta: { csv: (shift) => formatBusinessInstant(shift.endsAt) } },
    { id: "call", header: "Call time", accessorFn: (shift) => shift.arrivesAt ?? "",
      cell: ({ row }) => formatBusinessInstant(row.original.arrivesAt) || "—",
      meta: { csv: (shift) => formatBusinessInstant(shift.arrivesAt) } },
    { id: "venue", header: "Venue", accessorFn: (shift) => [shift.venue, shift.address].filter(Boolean).join(", "),
      cell: ({ row }) => [row.original.venue, row.original.address].filter(Boolean).join(", ") || "—" },
    { id: "status", header: "Status", accessorFn: (shift) => shift.eventStatus,
      cell: ({ row }) => <StatusPill status={row.original.eventStatus} /> },
  ];
}

// The event's Staff section, with the trail (FLOW-397).
const useOpenShift = () => {
  const navigate = useNavigate();
  return (shift: ShiftRow) => navigate(`/events/${shift.eventId}?tab=staff`);
};

function MyShifts() {
  const [past, setPast] = useState(false);
  const shifts = useResource(["schedule", "my-shifts", past], () => scheduleApi.myShifts(past));
  const open = useOpenShift();
  const now = today();
  return (
    <Section title={<T id="schedule.my-shifts.title">My shifts</T>}
      action={<label className="checkbox-filter"><RoundCheck checked={past} onChange={(event) => setPast(event.target.checked)} /><T id="schedule.my-shifts.show-past">Show past</T></label>}>
      {shifts.error ? <ErrorText message={shifts.error} /> : !shifts.data ? <LoadingSkeleton /> : shifts.data.length ? (
        <DataTable copyKey="staffing.schedule.my-shifts" exportName="my-shifts" data={shifts.data} columns={shiftColumns(false)}
          onRow={open} label={<T id="schedule.my-shifts.label">shifts</T>}
          rowClassName={(shift) => { const state = rowState(shift, now); return state ? `task-row--${state}` : undefined; }} />
      ) : (
        <p className="task-empty">{past
          ? <T id="schedule.my-shifts.no-past">No past shifts.</T>
          : <T id="schedule.my-shifts.none">No upcoming shifts. Shifts you're assigned on an event's Staff section show here.</T>}</p>
      )}
    </Section>
  );
}

function AllShifts() {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => addLocalDays(today(), 30));
  const [eventIds, setEventIds] = useState<string[]>([]);
  const [positions, setPositions] = useState<string[]>([]);
  const [staff, setStaff] = useState<string[]>([]);
  const shifts = useResource(["schedule", "all-shifts", from, to], () => scheduleApi.allShifts({ from, to }));
  const open = useOpenShift();
  const now = today();
  const rows = shifts.data ?? [];
  const unique = (values: [string, string][]) => [...new Map(values)].map(([value, label]) => ({ value, label, text: label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const eventLabel = useCopy("schedule.all-shifts.event", "Event");
  const positionLabel = useCopy("schedule.all-shifts.position", "Position");
  const staffLabel = useCopy("schedule.all-shifts.staff", "Staff");
  const OPEN = "open";
  const shown = rows.filter((shift) =>
    (!eventIds.length || eventIds.includes(shift.eventId)) &&
    (!positions.length || positions.includes(shift.position)) &&
    (!staff.length || staff.includes(shift.assigneeId ?? OPEN)));
  return (
    <Section title={<T id="schedule.all-shifts.title">All shifts</T>}>
      <FilterBar>
        <FormField label={<T id="schedule.all-shifts.from">From</T>}>
          <input type="date" aria-label="From" value={from} onChange={(event) => event.target.value && setFrom(event.target.value)} />
        </FormField>
        <FormField label={<T id="schedule.all-shifts.to">To</T>}>
          <input type="date" aria-label="To" value={to} onChange={(event) => event.target.value && setTo(event.target.value)} />
        </FormField>
        <LayoutItem id="schedule.event" name="Event"><Dropdown multiple checkboxes searchable variant="filter" aria-label={eventLabel} placeholder={<>{eventLabel}</>}
          value={eventIds} onValueChange={setEventIds}
          options={unique(rows.map((shift) => [shift.eventId, shift.eventName]))} /></LayoutItem>
        <LayoutItem id="schedule.position" name="Position"><Dropdown multiple checkboxes searchable variant="filter" aria-label={positionLabel} placeholder={<>{positionLabel}</>}
          value={positions} onValueChange={setPositions}
          options={unique(rows.map((shift) => [shift.position, shift.position]))} /></LayoutItem>
        <LayoutItem id="schedule.staff" name="Staff"><Dropdown multiple checkboxes searchable variant="filter" aria-label={staffLabel} placeholder={<>{staffLabel}</>}
          value={staff} onValueChange={setStaff}
          options={[{ value: OPEN, label: "Open", text: "Open" },
            ...unique(rows.filter((shift) => shift.assigneeId).map((shift) => [shift.assigneeId!, shift.assigneeName || "—"]))]} /></LayoutItem>
      </FilterBar>
      {shifts.error ? <ErrorText message={shifts.error} /> : !shifts.data ? <LoadingSkeleton /> : shown.length ? (
        <DataTable copyKey="staffing.schedule.all-shifts" exportName="all-shifts" data={shown} columns={shiftColumns(true)}
          onRow={open} label={<T id="schedule.all-shifts.label">shifts</T>}
          rowClassName={(shift) => { const state = rowState(shift, now); return state ? `task-row--${state}` : undefined; }} />
      ) : (
        <p className="task-empty"><T id="schedule.all-shifts.none">No shifts in this range.</T></p>
      )}
    </Section>
  );
}

export function StaffingSchedulePage() {
  const { actor } = usePermissions();
  return (
    <>
      <PageHeader pageKey="staffing.schedule" eyebrow={<T id="notes.schedule.eyebrow">Staffing</T>} title={<T id="notes.schedule.title">Schedule</T>} />
      <PageGrid pageKey="staffing.schedule">
        <Block id="my-shifts" name="My shifts" h={14}><MyShifts /></Block>
        {seesAllShifts(actor) && <Block id="all-shifts" name="All shifts" h={18}><AllShifts /></Block>}
        <Block id="pinned-note" name="Notes" h={12}><PinnedNoteBlock /></Block>
      </PageGrid>
    </>
  );
}

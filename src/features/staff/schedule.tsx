import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { editsSchedule, type ShiftRow, type TimeOff } from "../../../shared/schedule";
import { formatBusinessDate, formatBusinessInstant, utcToBusinessTime } from "../../../shared/time";
import { Plural, T, useCopy } from "../../app/copy";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { DataTable, ErrorText, FormField, LoadingSkeleton, PageHeader, Section } from "../../components/shared";
import { Button } from "../../components/ui/button";
import { SegmentedControl } from "../../components/ui/segmented-control";
import { queryClient } from "../../app/queryClient";
import { RoundCheck } from "../../components/ui/round-check";
import { StatusPill } from "../../components/ui/status-pill";
import { scheduleApi } from "../../services/schedule";
import { PinnedNoteBlock } from "../notes/notes-pages";
// The task tables' row colors (FLOW-345).
import "../tasks/tasks.css";
import "./schedule.css";
import { LayoutItem } from "../../app/live-edit/layout-row";
import { ScheduleGrid } from "./schedule-grid";
import { StaffingSheet } from "./staffing-sheet";

// Staffing › Schedule. Admin and Sales Manager plan the crew in the staffing
// sheet (List, FLOW-617) or the week Grid (FLOW-618), then Publish (FLOW-620).
// Everyone has My shifts (FLOW-410: published shifts only; a row opens the
// event's Staff section) and their own availability and time off (FLOW-619),
// and the pinned Notes card (FLOW-355).

const dateLabel = formatBusinessDate;
const today = () => utcToBusinessTime(new Date()).date;
// Today's shifts and past ones get the task tables' row colors (FLOW-345).
const rowState = (shift: ShiftRow, now: string) => (shift.date === now ? "today" : shift.date < now ? "done" : undefined);

function shiftColumns(): ColumnDef<ShiftRow, unknown>[] {
  return [
    { id: "date", header: "Date", accessorFn: (shift) => shift.date, cell: ({ row }) => dateLabel(row.original.date),
      meta: { csv: (shift) => formatBusinessDate(shift.date) } },
    { id: "event", header: "Event", accessorFn: (shift) => shift.eventName },
    { id: "position", header: "Position", accessorFn: (shift) => shift.position },
    // FLOW-617: the role's time as typed on the staffing sheet.
    { id: "time", header: "Time", accessorFn: (shift) => shift.time, cell: ({ row }) => row.original.time || "—" },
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
        <DataTable copyKey="staffing.schedule.my-shifts" exportName="my-shifts" data={shifts.data} columns={shiftColumns()}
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

const statusLabels: Record<TimeOff["status"], { id: string; text: string }> = {
  pending: { id: "schedule.time-off.status.pending", text: "Waiting for approval" },
  approved: { id: "schedule.time-off.status.approved", text: "Approved" },
  declined: { id: "schedule.time-off.status.declined", text: "Declined" },
  withdrawn: { id: "schedule.time-off.status.withdrawn", text: "Withdrawn" },
};

// FLOW-619: days the person can't work. Unavailable counts at once; a time off
// request waits for the Admin's approval, and its outcome shows here.
function MyTimeOff() {
  const entries = useResource(["schedule", "time-off", "mine"], () => scheduleApi.timeOff());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const notePlaceholder = useCopy("schedule.time-off.note.placeholder", "Note (optional)");
  const save = async (kind: TimeOff["kind"]) => {
    setError("");
    setSaving(true);
    try {
      await scheduleApi.addTimeOff({ kind, from, to: to < from ? from : to, note });
      setNote("");
      entries.reload();
      void queryClient.invalidateQueries({ queryKey: ["schedule"] });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (entry: TimeOff) => {
    setError("");
    try {
      await scheduleApi.removeTimeOff(entry.id);
      entries.reload();
      void queryClient.invalidateQueries({ queryKey: ["schedule"] });
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void save("unavailable"); };
  return (
    <Section title={<T id="schedule.time-off.title">My availability</T>}>
      <form className="time-off-form" onSubmit={submit}>
        <FormField label={<T id="schedule.time-off.from">From</T>}>
          <input type="date" aria-label="Off from" value={from} onChange={(event) => event.target.value && setFrom(event.target.value)} />
        </FormField>
        <FormField label={<T id="schedule.time-off.to">To</T>}>
          <input type="date" aria-label="Off to" value={to} onChange={(event) => event.target.value && setTo(event.target.value)} />
        </FormField>
        <input aria-label="Note" value={note} placeholder={notePlaceholder} data-copy-id="schedule.time-off.note.placeholder"
          onChange={(event) => setNote(event.target.value)} />
        <Button type="submit" disabled={saving}><T id="schedule.time-off.mark-unavailable">Mark unavailable</T></Button>
        <Button type="button" variant="outline" disabled={saving} onClick={() => void save("request")}>
          <T id="schedule.time-off.request">Request time off</T>
        </Button>
      </form>
      <ErrorText message={error} />
      {entries.error ? <ErrorText message={entries.error} /> : !entries.data ? <LoadingSkeleton /> : entries.data.length ? (
        <ul className="time-off-list">
          {entries.data.map((entry) => (
            <li key={entry.id} data-status={entry.status}>
              <span>{formatBusinessDate(entry.from)}{entry.to !== entry.from && <> – {formatBusinessDate(entry.to)}</>}</span>
              <span>{entry.kind === "unavailable"
                ? <T id="schedule.time-off.unavailable">Unavailable</T>
                : <T id={statusLabels[entry.status].id}>{statusLabels[entry.status].text}</T>}</span>
              {entry.note && <span className="time-off-note">{entry.note}</span>}
              <Button variant="outline" onClick={() => void remove(entry)}><T id="schedule.time-off.remove">Remove</T></Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="task-empty"><T id="schedule.time-off.none">No days marked. Mark the days you can't work, or ask for time off.</T></p>
      )}
    </Section>
  );
}

type View = "list" | "grid";

function PublishButton() {
  const sheet = useResource(["schedule", "unpublished"], async () => (await scheduleApi.unpublished()).count);
  const [message, setMessage] = useState<"" | "published" | "nothing">("");
  const [notified, setNotified] = useState(0);
  const [error, setError] = useState("");
  const count = sheet.data ?? 0;
  const publish = async () => {
    setError("");
    try {
      const result = await scheduleApi.publish();
      setNotified(result.notified);
      setMessage(result.published ? "published" : "nothing");
      void queryClient.invalidateQueries({ queryKey: ["schedule"] });
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  return (
    <span className="schedule-publish">
      <Button disabled={!count} onClick={() => void publish()}>
        <T id="schedule.publish.button" values={{ count }}>{"Publish ({count})"}</T>
      </Button>
      {message === "published" && <span role="status"><Plural id="schedule.publish.done" count={notified} one="Published. {count} person notified." other="Published. {count} people notified." /></span>}
      {message === "nothing" && <span role="status"><T id="schedule.publish.nothing">Nothing to publish.</T></span>}
      {error && <ErrorText message={error} />}
    </span>
  );
}

export function StaffingSchedulePage() {
  const { actor } = usePermissions();
  const editor = editsSchedule(actor);
  const [view, setView] = useState<View>("list");
  const listLabel = useCopy("schedule.view.list", "List");
  const gridLabel = useCopy("schedule.view.grid", "Grid");
  return (
    <>
      <PageHeader pageKey="staffing.schedule" eyebrow={<T id="notes.schedule.eyebrow">Staffing</T>} title={<T id="notes.schedule.title">Schedule</T>}>
        {editor && <LayoutItem id="schedule.view" name="List / Grid">
          <SegmentedControl label="View" value={view} onChange={setView}
            options={[{ value: "list", label: listLabel }, { value: "grid", label: gridLabel }]} />
        </LayoutItem>}
        {editor && <LayoutItem id="schedule.publish" name="Publish"><PublishButton /></LayoutItem>}
      </PageHeader>
      <PageGrid pageKey="staffing.schedule">
        {editor && <Block id="staffing" name="Staffing" h={24}>
          <Section title={view === "list" ? <T id="schedule.staffing.title">Staffing sheet</T> : <T id="schedule.week.title">Week</T>}>
            {view === "list" ? <StaffingSheet /> : <ScheduleGrid />}
          </Section>
        </Block>}
        <Block id="my-shifts" name="My shifts" h={14}><MyShifts /></Block>
        <Block id="time-off" name="My availability" h={10}><MyTimeOff /></Block>
        <Block id="pinned-note" name="Notes" h={12}><PinnedNoteBlock /></Block>
      </PageGrid>
    </>
  );
}

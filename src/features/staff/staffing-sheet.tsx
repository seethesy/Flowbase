import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { listOptions } from "../../../shared/settings";
import {
  isOff,
  roleIsFor,
  type SchedulePerson,
  type SheetEvent,
  type SheetRole,
  type StaffingSheet as Sheet,
  type TimeOff,
} from "../../../shared/schedule";
import { formatBusinessDate, formatBusinessWeekdayDate, utcToBusinessTime } from "../../../shared/time";
import { Plural, T, useCopy } from "../../app/copy";
import { useResource } from "../../app/useResource";
import { confirmDialog, ErrorText, LoadingSkeleton } from "../../components/shared";
import { Button } from "../../components/ui/button";
import { Dropdown } from "../../components/ui/Dropdown";
import { RoundCheck } from "../../components/ui/round-check";
import { deletionsApi } from "../../services/deletions";
import { scheduleApi } from "../../services/schedule";
import { useBusinessSettings } from "../../services/settings";
import { queryClient } from "../../app/queryClient";

// Staffing › Schedule's List view (FLOW-617): one row per event with Date, Event
// (name and phases), Staff (roles: person and time) and Notes. Every change saves
// on its own. Rows are selected on their date cells (click, drag, Shift-click)
// for Delete rows, which moves the events to Deleted records.

const today = () => utcToBusinessTime(new Date()).date;
const ALL = "all";

// A text box that saves when it loses focus (or on Enter, for one line).
function SaveOnBlur({ value, onSave, multiline, autoFocus, ...props }: {
  value: string;
  onSave: (value: string) => void;
  multiline?: boolean;
  autoFocus?: boolean;
  "aria-label": string;
  placeholder?: string;
  list?: string;
  className?: string;
  "data-copy-id"?: string;
}) {
  const [text, setText] = useState(value);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // A saved value arriving while the person is typing doesn't overwrite them.
  useEffect(() => { if (document.activeElement !== field.current) setText(value); }, [value]);
  const save = () => { if (text.trim() !== value.trim()) onSave(text.trim()); };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !multiline) (event.target as HTMLInputElement).blur();
    if (event.key === "Escape") { setText(value); }
  };
  return multiline
    ? <textarea {...props} ref={field} value={text} rows={3} onChange={(event) => setText(event.target.value)} onBlur={save} onKeyDown={onKeyDown} />
    : <input {...props} ref={field} autoFocus={autoFocus} onFocus={(event) => autoFocus && event.target.select()} value={text}
      onChange={(event) => setText(event.target.value)} onBlur={save} onKeyDown={onKeyDown} />;
}

function PeopleList({ id, staff, timeOff, date }: { id: string; staff: SchedulePerson[]; timeOff: TimeOff[]; date: string }) {
  const off = useCopy("staffing-sheet.people.off", "(off)");
  return <datalist id={id}>
    {staff.map((person) => <option key={person.id} value={person.name} label={isOff(timeOff, person.id, date) ? `${person.name} ${off}` : undefined} />)}
  </datalist>;
}

function RoleLine({ role, positions, listId, highlighted, onSave, onRemove }: {
  role: SheetRole;
  positions: { value: string; label: string }[];
  listId: string;
  highlighted: boolean;
  onSave: (input: { position?: string; person?: string; time?: string }) => void;
  onRemove: () => void;
}) {
  const noOne = useCopy("staffing-sheet.role.no-one", "No one yet");
  const timePlaceholder = useCopy("staffing-sheet.role.time.placeholder", "Time");
  const removeLabel = useCopy("staffing-sheet.role.remove", "Remove role");
  return (
    <li className={`sheet-role${highlighted ? " is-highlighted" : ""}`} data-role-id={role.id}>
      <Dropdown searchable aria-label="Role" value={role.position} onValueChange={(position) => position && onSave({ position })}
        options={[...(positions.some((option) => option.value === role.position) ? [] : [{ value: role.position, label: role.position, text: role.position }]),
          ...positions.map((option) => ({ ...option, text: option.label }))]} />
      <SaveOnBlur aria-label="Person" className="sheet-person" list={listId} value={role.name} placeholder={noOne}
        data-copy-id="staffing-sheet.role.no-one" onSave={(person) => onSave({ person })} />
      <SaveOnBlur aria-label="Time" className="sheet-time" value={role.time} placeholder={timePlaceholder}
        data-copy-id="staffing-sheet.role.time.placeholder" onSave={(time) => onSave({ time })} />
      {role.pending && <span className="schedule-pending" title="Not published yet" aria-label="Not published yet" />}
      <button type="button" className="sheet-remove" aria-label={removeLabel} onClick={onRemove}>×</button>
    </li>
  );
}

function SheetRow({ event, index, sameDay, selected, focus, staff, timeOff, person, onSelect, onDragSelect, onChange }: {
  event: SheetEvent;
  index: number;
  sameDay: boolean;
  selected: boolean;
  focus: boolean;
  staff: SchedulePerson[];
  timeOff: TimeOff[];
  person: SchedulePerson | null;
  onSelect: (index: number, event: MouseEvent) => void;
  onDragSelect: (index: number) => void;
  onChange: (save: () => Promise<SheetEvent>) => void;
}) {
  const settings = useBusinessSettings();
  const positions = listOptions(settings.lists.staff_position).map((option) => ({ value: option.label, label: option.label }));
  const [newPhase, setNewPhase] = useState(false);
  const phasePlaceholder = useCopy("staffing-sheet.phase.placeholder", "e.g. 7AM–10AM Early load-in");
  const notesPlaceholder = useCopy("staffing-sheet.notes.placeholder", "Notes");
  const removePhase = useCopy("staffing-sheet.phase.remove", "Remove phase");
  const addRole = useCopy("staffing-sheet.role.add", "+ Add role");
  const listId = `sheet-people-${event.id}`;
  const setPhases = (phases: string[]) => onChange(() => scheduleApi.updateEvent(event.id, { phases }));
  const filled = event.roles.filter((role) => role.name).length;
  return (
    <tr className={selected ? "is-selected" : undefined} data-event-id={event.id} aria-selected={selected}>
      <td className="sheet-date" onMouseDown={(mouse) => { if ((mouse.target as HTMLElement).tagName !== "INPUT") onSelect(index, mouse); }}
        onMouseEnter={() => onDragSelect(index)}>
        <span className="sheet-day">{sameDay ? <T id="staffing-sheet.date.same-day">same day</T> : formatBusinessWeekdayDate(event.date)}</span>
        <input type="date" aria-label="Date" value={event.date}
          onChange={(change) => change.target.value && change.target.value !== event.date &&
            onChange(() => scheduleApi.updateEvent(event.id, { date: change.target.value }))} />
      </td>
      <td className="sheet-event">
        <SaveOnBlur aria-label="Event name" className="sheet-title" value={event.title} autoFocus={focus}
          onSave={(title) => title && onChange(() => scheduleApi.updateEvent(event.id, { title }))} />
        <label className="sheet-internal">
          <RoundCheck checked={event.internal} onChange={(change) => onChange(() => scheduleApi.updateEvent(event.id, { internal: change.target.checked }))} />
          <T id="staffing-sheet.event.internal">Internal</T>
        </label>
        <ul className="sheet-phases">
          {event.phases.map((phase, i) => (
            <li key={`${i}-${phase}`}>
              <SaveOnBlur aria-label="Phase" value={phase}
                onSave={(text) => setPhases(text ? event.phases.map((old, j) => (j === i ? text : old)) : event.phases.filter((_, j) => j !== i))} />
              <button type="button" className="sheet-remove" aria-label={removePhase} onClick={() => setPhases(event.phases.filter((_, j) => j !== i))}>×</button>
            </li>
          ))}
          {newPhase && (
            <li><SaveOnBlur aria-label="Phase" value="" autoFocus placeholder={phasePlaceholder} data-copy-id="staffing-sheet.phase.placeholder"
              onSave={(text) => { setNewPhase(false); if (text) setPhases([...event.phases, text]); }} /></li>
          )}
        </ul>
        <button type="button" className="link-button" onClick={() => setNewPhase(true)}><T id="staffing-sheet.phase.add">+ Add phase</T></button>
      </td>
      <td className="sheet-staff">
        <PeopleList id={listId} staff={staff} timeOff={timeOff} date={event.date} />
        <ul className="sheet-roles">
          {event.roles.map((role) => (
            <RoleLine key={role.id} role={role} positions={positions} listId={listId}
              highlighted={person !== null && roleIsFor(role, person)}
              onSave={(input) => onChange(() => scheduleApi.updateRole(role.id, input))}
              onRemove={() => onChange(() => scheduleApi.removeRole(role.id))} />
          ))}
        </ul>
        <div className="sheet-role-actions">
          <Dropdown searchable variant="filter" aria-label={addRole} value="" placeholder={<>{addRole}</>}
            onValueChange={(position) => position && onChange(() => scheduleApi.addRole(event.id, position))}
            options={positions.map((option) => ({ ...option, text: option.label }))} />
          <span className="sheet-filled">
            <T id="staffing-sheet.roles.filled" values={{ filled, total: event.roles.length }}>{"{filled} of {total} roles filled"}</T>
          </span>
        </div>
      </td>
      <td className="sheet-notes">
        <SaveOnBlur multiline aria-label="Notes" value={event.notes} placeholder={notesPlaceholder} data-copy-id="staffing-sheet.notes.placeholder"
          onSave={(notes) => onChange(() => scheduleApi.updateEvent(event.id, { notes }))} />
      </td>
    </tr>
  );
}

export function StaffingSheet() {
  const [past, setPast] = useState(false);
  const sheet = useResource(["schedule", "sheet", past], () => scheduleApi.sheet(past));
  const [personId, setPersonId] = useState(ALL);
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<number | null>(null);
  const dragging = useRef(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const allStaff = useCopy("staffing-sheet.person-filter.all", "All staff");
  useEffect(() => {
    const stop = () => { dragging.current = false; };
    window.addEventListener("mouseup", stop);
    return () => window.removeEventListener("mouseup", stop);
  }, []);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 1500);
    return () => window.clearTimeout(timer);
  }, [saved]);
  if (sheet.error) return <ErrorText message={sheet.error} />;
  if (!sheet.data) return <LoadingSkeleton />;
  const data: Sheet = sheet.data;
  const person = data.staff.find((member) => member.id === personId) ?? null;
  const rows = person ? data.events.filter((event) => event.roles.some((role) => roleIsFor(role, person))) : data.events;
  const shifts = person ? rows.flatMap((event) => event.roles).filter((role) => roleIsFor(role, person)).length
    : data.events.reduce((sum, event) => sum + event.roles.length, 0);

  const refresh = () => {
    sheet.reload();
    void queryClient.invalidateQueries({ queryKey: ["schedule"] });
  };
  const change = async (save: () => Promise<SheetEvent>) => {
    setError("");
    try {
      const row = await save();
      sheet.replace({ ...data, events: data.events.map((event) => (event.id === row.id ? row : event)) });
      setSaved(true);
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  const range = (from: number, to: number) => rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((event) => event.id);
  const onSelect = (index: number, mouse: MouseEvent) => {
    mouse.preventDefault();
    if (mouse.shiftKey && anchor.current !== null) { setSelected(range(anchor.current, index)); return; }
    anchor.current = index;
    dragging.current = true;
    setSelected([rows[index].id]);
  };
  const onDragSelect = (index: number) => {
    if (dragging.current && anchor.current !== null) setSelected(range(anchor.current, index));
  };
  const addEvent = async () => {
    setError("");
    try {
      const created = await scheduleApi.addEvent({ title: "New event", date: today() });
      sheet.replace({ ...data, events: [...data.events, created].sort((a, b) => a.date.localeCompare(b.date)) });
      setFocusId(created.id);
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  const deleteRows = async () => {
    const chosen = data.events.filter((event) => selected.includes(event.id));
    const ok = await confirmDialog({
      title: <Plural id="staffing-sheet.delete.title" count={chosen.length} one="Delete {count} row?" other="Delete {count} rows?" />,
      body: <>
        <p><T id="staffing-sheet.delete.body">These events move to Deleted records, where an Admin can restore them.</T></p>
        <ul className="sheet-delete-list">{chosen.map((event) => <li key={event.id}>{formatBusinessDate(event.date)} · {event.title}</li>)}</ul>
      </>,
      confirmLabel: <T id="staffing-sheet.delete.confirm">Delete</T>,
      tone: "danger",
    });
    if (!ok) return;
    try {
      await deletionsApi.remove("event", chosen.map((event) => event.id));
      setSelected([]);
      sheet.replace({ ...data, events: data.events.filter((event) => !selected.includes(event.id)) });
      refresh();
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  return (
    <div className="staffing-sheet">
      <div className="sheet-toolbar">
        <Dropdown searchable variant="filter" aria-label="Person filter" value={personId} onValueChange={(value) => setPersonId(value || ALL)}
          options={[{ value: ALL, label: allStaff, text: allStaff }, ...data.staff.map((member) => ({ value: member.id, label: member.name, text: member.name }))]} />
        <span className="sheet-count" data-testid="sheet-count">
          {person
            ? <Plural id="staffing-sheet.person-filter.shifts" count={shifts} one="{count} shift" other="{count} shifts" />
            : <Plural id="staffing-sheet.person-filter.roles" count={shifts} one="{count} role" other="{count} roles" />}
        </span>
        <label className="checkbox-filter"><RoundCheck checked={past} onChange={(event) => setPast(event.target.checked)} /><T id="staffing-sheet.show-past">Show past</T></label>
        <span className="sheet-toolbar-end">
          {saved && <span role="status" className="sheet-saved"><T id="staffing-sheet.saved">Saved</T></span>}
          <Button variant="destructive" disabled={!selected.length} onClick={() => void deleteRows()}>
            {selected.length
              ? <Plural id="staffing-sheet.delete.button" count={selected.length} one="Delete {count} row" other="Delete {count} rows" />
              : <T id="staffing-sheet.delete.rows">Delete rows</T>}
          </Button>
          <Button onClick={() => void addEvent()}><T id="staffing-sheet.add-event">+ Add event</T></Button>
        </span>
      </div>
      <ErrorText message={error} />
      {rows.length ? (
        <table className="sheet-table">
          <thead>
            <tr>
              <th><T id="staffing-sheet.column.date">Date</T></th>
              <th><T id="staffing-sheet.column.event">Event</T></th>
              <th><T id="staffing-sheet.column.staff">Staff</T></th>
              <th><T id="staffing-sheet.column.notes">Notes</T></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((event, index) => (
              <SheetRow key={event.id} event={event} index={index} sameDay={index > 0 && rows[index - 1].date === event.date}
                selected={selected.includes(event.id)} focus={focusId === event.id} staff={data.staff} timeOff={data.timeOff}
                person={person} onSelect={onSelect} onDragSelect={onDragSelect} onChange={(save) => void change(save)} />
            ))}
          </tbody>
        </table>
      ) : (
        <p className="task-empty">{person
          ? <T id="staffing-sheet.none-for-person">No events with a role for this person.</T>
          : <T id="staffing-sheet.none">No upcoming events. + Add event adds one.</T>}</p>
      )}
    </div>
  );
}

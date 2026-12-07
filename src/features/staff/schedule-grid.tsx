import { useState, type DragEvent } from "react";
import { isOff, type ScheduleWeek, type WeekRole } from "../../../shared/schedule";
import { addLocalDays, formatBusinessWeekdayDate, utcToBusinessTime } from "../../../shared/time";
import { Plural, T, useCopy } from "../../app/copy";
import { queryClient } from "../../app/queryClient";
import { optimistic } from "../../app/optimistic";
import { useResource } from "../../app/useResource";
import { ErrorText, LoadingSkeleton, RecordBubble } from "../../components/shared";
import { Button } from "../../components/ui/button";
import { Dropdown } from "../../components/ui/Dropdown";
import { scheduleApi } from "../../services/schedule";

// Staffing › Schedule's Grid view (FLOW-618): a week of the same roles as the
// staffing sheet, one row per active person and one column per day, with Open
// shifts on top. Drag a role onto a person's cell to assign it, or click it and
// pick a person; drag it back to Open shifts (or pick Open) to unassign. People
// who are off that day are greyed (FLOW-619); nothing warns about double-booking.

const ALL = "all";
const OPEN = "open";
const today = () => utcToBusinessTime(new Date()).date;

// A shift card: the event is a bubble that opens it (FLOW-663); a click
// anywhere else on the card (or Enter on its role line) opens the assign picker.
// Text wraps inside the card (FLOW-661).
function RoleChip({ role, onPick }: { role: WeekRole; onPick: (role: WeekRole) => void }) {
  return (
    <div className={`grid-role${role.assigneeId ? "" : " is-open"}`} draggable data-role-id={role.id}
      onDragStart={(event) => { event.dataTransfer.setData("text/plain", role.id); event.dataTransfer.effectAllowed = "move"; }}
      onClick={(event) => { if (!(event.target as Element).closest("a")) onPick(role); }}>
      <RecordBubble kind="event" id={role.eventId}>{role.eventTitle}</RecordBubble>
      <button type="button" className="grid-role-line">{role.position}{role.time && <> · {role.time}</>}</button>
      {!role.assigneeId && role.personName && <em className="grid-typed">{role.personName}</em>}
    </div>
  );
}

export function ScheduleGrid() {
  const [from, setFrom] = useState(today);
  const week = useResource(["schedule", "week", from], () => scheduleApi.week(from), { keepPrevious: true });
  const [position, setPosition] = useState(ALL);
  const [picking, setPicking] = useState<WeekRole | null>(null);
  const [error, setError] = useState("");
  const allRoles = useCopy("schedule-grid.position-filter.all", "All roles");
  const openLabel = useCopy("schedule-grid.pick.open", "Open (no one)");
  const pickLabel = useCopy("schedule-grid.pick.label", "Person");
  if (week.error) return <ErrorText message={week.error} />;
  if (!week.data) return <LoadingSkeleton />;
  const data: ScheduleWeek = week.data;
  const roles = data.roles.filter((role) => position === ALL || role.position === position);
  const positions = [...new Set(data.roles.map((role) => role.position))].sort();
  const cellRoles = (personId: string | null, day: string) =>
    roles.filter((role) => role.date === day && (personId ? role.assigneeId === personId : !role.assigneeId));

  const assign = async (roleId: string, assigneeId: string | null) => {
    setError("");
    setPicking(null);
    const role = data.roles.find((item) => item.id === roleId);
    if (!role || role.assigneeId === assigneeId) return;
    // FLOW-669: the role moves to its new cell at once; the week loads once more
    // after the save (the role's name and the person's other cells come from it).
    const name = assigneeId ? (data.staff.find((each) => each.id === assigneeId)?.name ?? role.name) : "";
    try {
      await optimistic({
        queries: { queryKey: ["schedule", "week", from], exact: true },
        apply: (cached) => ({
          ...(cached as ScheduleWeek),
          roles: (cached as ScheduleWeek).roles.map((each) => each.id === roleId ? { ...each, assigneeId, personName: "", name } : each),
        }),
        save: () => scheduleApi.updateRole(roleId, { assigneeId }),
        reconcile: true,
        queue: `schedule-role:${roleId}`,
      });
      void queryClient.invalidateQueries({ queryKey: ["schedule"], predicate: (query) => !(query.queryKey[1] === "week" && query.queryKey[2] === from) });
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  const dropOn = (assigneeId: string | null) => ({
    onDragOver: (event: DragEvent) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const roleId = event.dataTransfer.getData("text/plain");
      if (roleId) void assign(roleId, assigneeId);
    },
  });
  return (
    <div className="schedule-grid">
      <div className="sheet-toolbar">
        <Button variant="outline" aria-label="Previous week" onClick={() => setFrom(addLocalDays(data.from, -7))}>‹</Button>
        <Button variant="outline" onClick={() => setFrom(today())}><T id="schedule-grid.this-week">This week</T></Button>
        <Button variant="outline" aria-label="Next week" onClick={() => setFrom(addLocalDays(data.from, 7))}>›</Button>
        <span className="grid-week" data-testid="grid-week">
          <T id="schedule-grid.week-of" values={{ date: formatBusinessWeekdayDate(data.from) }}>{"Week of {date}"}</T>
        </span>
        <Dropdown searchable variant="filter" aria-label="Role filter" value={position} onValueChange={(value) => setPosition(value || ALL)}
          options={[{ value: ALL, label: allRoles, text: allRoles }, ...positions.map((value) => ({ value, label: value, text: value }))]} />
      </div>
      <ErrorText message={error} />
      {picking && (
        <div className="grid-pick" role="group" aria-label="Assign role">
          <span><strong>{picking.eventTitle}</strong> · {picking.position}</span>
          <Dropdown searchable aria-label={pickLabel} value={picking.assigneeId ?? OPEN}
            onValueChange={(value) => void assign(picking.id, value && value !== OPEN ? value : null)}
            options={[{ value: OPEN, label: openLabel, text: openLabel },
              ...data.staff.map((person) => ({ value: person.id, text: person.name,
                label: <>{person.name}{isOff(data.timeOff, person.id, picking.date) && <> <T id="schedule-grid.pick.off">(off)</T></>}</> }))]} />
          <Button variant="outline" onClick={() => setPicking(null)}><T id="schedule-grid.pick.close">Close</T></Button>
        </div>
      )}
      <div className="grid-scroll">
        <table className="grid-table">
          <thead>
            <tr>
              <th><T id="schedule-grid.column.staff">Staff</T></th>
              {data.days.map((day) => <th key={day}>{formatBusinessWeekdayDate(day)}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="grid-open-row" data-person="open">
              <th scope="row"><T id="schedule-grid.open-shifts">Open shifts</T></th>
              {data.days.map((day) => (
                <td key={day} data-day={day} {...dropOn(null)}>
                  {cellRoles(null, day).map((role) => <RoleChip key={role.id} role={role} onPick={setPicking} />)}
                </td>
              ))}
            </tr>
            {data.staff.map((person) => {
              const count = roles.filter((role) => role.assigneeId === person.id).length;
              return (
                <tr key={person.id} data-person={person.id}>
                  <th scope="row">
                    <RecordBubble kind="person" id={person.id}>{person.name}</RecordBubble>{" "}
                    <small className="grid-person-count"><Plural id="schedule-grid.person.roles" count={count} one="{count} role" other="{count} roles" /></small>
                  </th>
                  {data.days.map((day) => (
                    <td key={day} data-day={day} className={isOff(data.timeOff, person.id, day) ? "is-off" : undefined} {...dropOn(person.id)}>
                      {isOff(data.timeOff, person.id, day) && <span className="grid-off"><T id="schedule-grid.off">Off</T></span>}
                      {cellRoles(person.id, day).map((role) => <RoleChip key={role.id} role={role} onPick={setPicking} />)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

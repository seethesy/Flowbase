import type { ReactNode } from "react";
import { useResource } from "../../app/useResource";
import { T, useCopy } from "../../app/copy";
import { initials } from "../../components/record-display";
import { ErrorText, RecordBubble } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { staffApi } from "../../services/staff";
import { leadsApi } from "../../services/leads";

export function SalespersonName({ id, name, empty }: { id: string | null; name?: string | null; empty?: ReactNode }) {
  const people = useResource(["staff", "directory"], staffApi.list, { reference: true, enabled: Boolean(id && !name) });
  const resolved = name || people.data?.find((person) => person.id === id)?.name;
  // FLOW-662: a known salesperson is a person bubble to their staff page.
  if (resolved && id) return <span className="event-salesperson-name"><RecordBubble kind="person" id={id}>{resolved}</RecordBubble></span>;
  return <span className="event-salesperson-name">
    {resolved && <span className="avatar" aria-hidden="true">{initials(resolved)}</span>}
    {resolved || (id ? <T id="events.salesperson.unknown">Unknown user</T> : empty ?? <T id="events.salesperson.unassigned">Unassigned</T>)}
  </span>;
}

// FLOW-666: the salesperson picker, used in the event page's Edit (Event
// details) and the Operations page's lead section. It lists the same people
// the lead owners list does (active Admin, Sales Manager, Salesperson and,
// since FLOW-686, Marketing accounts, custom roles included); `allowNone` adds
// "No salesperson" (null).
export function SalespersonPicker({ value, onChange, allowNone = false, disabled = false }: {
  value: string | null;
  onChange: (id: string | null) => void;
  allowNone?: boolean;
  disabled?: boolean;
}) {
  const owners = useResource(["lead-owners"], leadsApi.owners, { reference: true });
  const none = useCopy("events.salesperson.none", "No salesperson");
  const choose = useCopy("events.salesperson.choose", "Choose a salesperson");
  return <>
    <Dropdown searchable aria-label="Choose salesperson" disabled={disabled} value={value ?? (allowNone ? "none" : "")}
      placeholder={choose}
      options={[...(owners.data ?? []).map((person) => ({ value: person.id, label: person.name })),
        ...(allowNone ? [{ value: "none", label: none, text: none }] : [])]}
      onValueChange={(next) => onChange(next === "none" || next === "" ? null : next)} />
    <ErrorText message={owners.error} />
  </>;
}

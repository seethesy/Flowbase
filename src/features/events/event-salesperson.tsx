import { useState } from "react";
import type { FlowEvent } from "../../../shared/core-records";
import { useResource } from "../../app/useResource";
import { usePermissions } from "../../app/permissions";
import { T } from "../../app/copy";
import { initials } from "../../components/record-display";
import { Button, ErrorText, RecordBubble } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { staffApi } from "../../services/staff";
import { leadsApi } from "../../services/leads";
import { eventsApi } from "../../services/core";
import { countOf, draftOf } from "./event-form";

export function SalespersonName({ id, name }: { id: string | null; name?: string | null }) {
  const people = useResource(["staff", "directory"], staffApi.list, { reference: true, enabled: Boolean(id && !name) });
  const resolved = name || people.data?.find((person) => person.id === id)?.name;
  // FLOW-662: a known salesperson is a person bubble to their staff page.
  if (resolved && id) return <span className="event-salesperson-name"><RecordBubble kind="person" id={id}>{resolved}</RecordBubble></span>;
  return <span className="event-salesperson-name">
    {resolved && <span className="avatar" aria-hidden="true">{initials(resolved)}</span>}
    {resolved || (id ? <T id="events.salesperson.unknown">Unknown user</T> : <T id="events.salesperson.unassigned">Unassigned</T>)}
  </span>;
}

export function EventSalesperson({ event, onSaved }: { event: FlowEvent; onSaved: () => void }) {
  const permissions = usePermissions();
  const [changing, setChanging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const owners = useResource(["lead-owners"], leadsApi.owners, { reference: true, enabled: changing });
  const save = async (id: string) => {
    setSaving(true); setError("");
    try {
      const draft = draftOf(event);
      await eventsApi.update(event.id, { ...draft, clientId: draft.clientId || null,
        guestCount: countOf(draft.guestCount), servingsCount: countOf(draft.servingsCount),
        assignedSalespersonId: id === "unassign" ? null : id, updatedAt: event.updatedAt });
      setChanging(false); onSaved();
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  };
  return <div className="event-salesperson">
    <SalespersonName id={event.assignedSalespersonId} />
    {permissions.can("leads.assign") && <Button variant="ghost" onClick={() => setChanging(!changing)}><T id="events.salesperson.change">Change</T></Button>}
    {changing && <Dropdown searchable aria-label="Choose salesperson" disabled={saving} value={event.assignedSalespersonId ?? "unassign"}
      options={[...(owners.data ?? []).map((person) => ({ value: person.id, label: person.name })), { value: "unassign", label: <T id="events.salesperson.unassign">Unassign</T>, text: "Unassign" }]}
      onValueChange={(value) => void save(value)} />}
    <ErrorText message={error || owners.error} />
  </div>;
}

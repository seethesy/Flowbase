import { RecordPageLayout } from "../../app/live-edit/record-page";
import { EventGlance } from "./event-glance";
import { SalespersonName, SalespersonPicker } from "./event-salesperson";
import "./event-detail.css";
import { PageHeader } from "../../components/shared";
import { discardChanges } from "../../components/shared/dialog";
import { TimeInput, focusInvalidTime } from "../../components/shared/time-input";
import { formatPhone } from "../../../shared/phone";
import { TrailBackLink } from "../../app/navigation-trail";
import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { contactRoleLabels, eventStatusSchema, type Client, type FlowEvent } from "../../../shared/core-records";
import { type HubSection } from "../../../shared/event-hub";
import { allPages, clientsApi, eventsApi, venuesApi } from "../../services/core";
import { preparationApi } from "../../services/preparation";
import { useResource } from "../../app/useResource";
import { useDebounced } from "../../app/paging";
import { Button, RecordBubble, Section, FoldableSections, FormField, InfoItem, LoadingSkeleton, ErrorText, UnsavedLeaveGuard } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { isStale } from "../../components/stale-reload";
import { ListSelect, ListSuggestions } from "../common/list-fields";
import type { ListKey } from "../../../shared/settings";
import { hidden, initials } from "../../components/record-display";
import { time } from "./event-format";
import { EventProductionSection } from "./production";
import { EventPaymentsSection } from "./event-payments";
import { EventStaffSection } from "./event-staff";
import { EventKitchenMenuSection, EventPullListSection } from "./event-preparation";
import { EventCardsMenu } from "./event-cards-menu";
import { EventDrinksSection } from "./event-drinks";
import { pullListCards, pullListKeys, pullListLabels } from "../../../shared/pull-list";
import { EventProposalsSection } from "./event-proposals";
import { EventDocsMenu, EventDocsRow } from "./event-docs";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { FieldCard, useShownFields } from "../../app/live-edit/field-card";
import { fieldAvailable } from "../../../shared/field-availability";
import { useUnsentCheck } from "./unsent-check";
import { recordFieldEditor, RecordEditing } from "../../app/live-edit/record-editing";
import { refreshCards } from "../../components/custom-card";
import { T, LabelT, useCopy } from "../../app/copy";
import { LayoutItem } from "../../app/live-edit/layout-row";
import { copySlug } from "../../../shared/copy";
import { legacyProposalRedirect } from "../../../shared/proposals";
import { paymentMethodLabels, paymentMethods, type PaymentMethod } from "../../../shared/payments";
import { StatusPill, StatusSelect } from "../../components/ui/status-pill";
import { statusLabels, when } from "./event-list";
import { countOf, draftOf, type EventDraft } from "./event-form";
import { QuickClient } from "./quick-client";
import { confirmArchive, confirmLost } from "./record-confirm";
import { usePermissions } from "../../app/permissions";
import { eventScope } from "../../../shared/policy";
import { staffApi } from "../../services/staff";
import { eventStaffApi } from "../../services/event-staff";
import { baseRole } from "../../../shared/access";

// The client and point of contact in the event page's Edit mode (FLOW-335), as
// the event form picks them: a search of the server as you type, the chosen
// client kept selectable, and that client's contacts.
export function EventClientInput({
  clientId,
  pocContactId,
  onChange,
}: {
  clientId: string;
  pocContactId: string | null;
  onChange: (change: { clientId: string; pocContactId: string | null }) => void;
}) {
  const searchPlaceholder = useCopy("events.event-form-fields.type-a-client-or-contact.placeholder", "Type a client or contact name");
  const [search, setSearch] = useState("");
  const term = useDebounced(search.trim());
  const clients = useResource(
    ["clients", "search", term],
    async () => (await clientsApi.list({ search: term || undefined })).rows,
    { reference: true, keepPrevious: true },
  );
  const listed = clients.data?.find((client) => client.id === clientId);
  const fetched = useResource(["clients", clientId], () => clientsApi.get(clientId), { enabled: Boolean(clientId && !listed) });
  // A client made with Create client (FLOW-370) before the search list has it.
  const [created, setCreated] = useState<Client | null>(null);
  const chosen = listed ?? (fetched.data?.id === clientId ? fetched.data : created?.id === clientId ? created : undefined);
  const options = [...(chosen && !listed ? [chosen] : []), ...(clients.data ?? [])];
  return (
    <span className="info-item-inputs">
      <input
        type="search"
        aria-label="Find client"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={searchPlaceholder}
        data-copy-id="events.event-form-fields.type-a-client-or-contact.placeholder"
      />
      <Dropdown aria-label="Client" value={clientId} onChange={(event) => onChange({ clientId: event.target.value, pocContactId: null })}>
        <option value="">No client</option>
        {options.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
      </Dropdown>
      <Dropdown aria-label="Point of contact" value={pocContactId ?? ""} onChange={(event) => onChange({ clientId, pocContactId: event.target.value || null })}>
        <option value="">No point of contact</option>
        {(chosen?.contacts ?? []).map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
      </Dropdown>
      <QuickClient onCreated={(client) => { setCreated(client); onChange({ clientId: client.id, pocContactId: client.contacts[0]?.id ?? null }); }} />
      <ErrorText message={clients.error ?? ""} />
    </span>
  );
}

// The event hub (FLOW-57): one page per event with a section for each part of it.
// Hub sections as page blocks (FLOW-253), named for the edit chrome.
const hubSectionNames: Record<HubSection, string> = {
  details: "Details",
  client: "Client",
  proposal: "Proposals",
  booking: "Booking",
  payments: "Payments",
  beo: "BEO",
  pull_list: "Pull list",
  kitchen_menu: "Menu",
  inventory: "Inventory",
  tasks: "Tasks",
  production: "Production",
  timeline: "Timeline",
  staff: "Staff",
  trucks: "Trucks",
  closeout: "Closeout",
  files: "Files",
  history: "History",
};

// FLOW-350: the hub sections whose cards start open. Details is three blocks
// (FLOW-429, detailBlocks below), each with its own default.
const openByDefault: ReadonlySet<HubSection> = new Set(["client", "proposal", "payments"]);

// The API decides which sections the user may see; a section whose module doesn't
// exist yet is never listed.
export function EventDetail() {
  const { id = "" } = useParams();
  const hub = useResource(
    ["event-hub", id],
    () => eventsApi.hub(id),
  );
  // FLOW-483: the cards this event shows or hides, and the ones this viewer
  // could see on the page (for the Cards menu).
  const cards = useResource(["event-cards", id], () => eventsApi.cards(id));
  // FLOW-492: a non-Admin is sent only the pull lists they pull, so only those
  // cards are on the page (and in the Cards menu). Shared with each card's load.
  const pulls = useResource(["event-pull-list", id], () => preparationApi.pullList(id), {
    enabled: Boolean(hub.data?.sections.includes("pull_list")),
  });
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  // Edit mode (FLOW-335): the event's own fields as inputs in place, saved
  // together. Null when not editing.
  const [editingCard, setEditingCard] = useState("event-details");
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [draftVersion, setDraftVersion] = useState<string>();
  const [areas, setAreas] = useState<string | undefined>(undefined);
  // FLOW-666: Production Lead and Assistants are edited in Event details and
  // saved through the production-leads route (its own permission and checks).
  const [leads, setLeads] = useState<{ productionLeadId: string | null; assistantLeadIds: string[] } | null>(null);
  const { actor, can } = usePermissions();
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [statusError, setStatusError] = useState("");
  const unsent = useUnsentCheck();
  const requiredText = useCopy("events.event-detail.required", "Required.");
  const noLead = useCopy("events.event-detail.no-production-lead", "Not named");
  // Edit shows the fields the page shows (FLOW-255): every one with the code
  // default, else the card's visible boxes.
  const shows = useShownFields("events.detail", "event-facts");
  const venues = useResource(["venues", "all"], () => allPages((cursor) => venuesApi.list({}, cursor)), {
    reference: true,
    enabled: draft !== null,
  });
  const staff = useResource(["staff"], () => staffApi.list(), { reference: true, enabled: draft !== null && can("events.production_leads") });
  // A draft belongs to one event: opening another leaves Edit mode.
  const [draftFor, setDraftFor] = useState(id);
  if (draftFor !== id) {
    setDraftFor(id);
    setDraft(null);
    setLeads(null);
    setEditError("");
  }
  // ?tab=<card> (Leads › Payment, the Docs card's Payment link) scrolls to that
  // card once the page has loaded (FLOW-379).
  const [params] = useSearchParams();
  const tab = params.get("tab");
  const loaded = Boolean(hub.data);
  useEffect(() => {
    if (!tab || !loaded) return;
    const section = document.querySelector(`[data-hub-section="${CSS.escape(tab.replace(/-/g, "_"))}"]`);
    section?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
    section?.scrollIntoView({ block: "start" });
  }, [tab, loaded, cards.data]);
  // FLOW-386: a lead is this record (FLOW-375), so its lead cards are here.
  // FLOW-436: the page's Edit edits the lead's fields too.

  const back = (
    <TrailBackLink to="/events/overview" actions={<Link to={`/events/${id}/operations`}><T id="events.navigation.operations">Operations</T></Link>}>
      <T id="events.event-detail.all-events">← All events</T>
    </TrailBackLink>
  );
  // FLOW-419: an old link to the proposal drawer (?proposal=<id>) lands on
  // the proposal's own page.
  const legacyProposal = legacyProposalRedirect(`?${params.toString()}`);
  if (legacyProposal) return <Navigate to={legacyProposal} replace />;
  if (tab && ["timeline", "trucks", "closeout", "files", "history", "activity", "tasks", "inventory", "planning", "preparation", "beo", "booking", "communication-log"].includes(tab))
    return <Navigate to={`/events/${id}/operations?${params}`} replace />;
  if (hub.error)
    return (
      <>
        {back}
        <ErrorText message={hub.error} />
      </>
    );
  if (!hub.data) return <LoadingSkeleton />;
  const { event: e, client, sections, canEdit, canChangeStatus } = hub.data;
  const hiddenHere = new Set(cards.data?.hidden ?? []);
  if (tab === "payments") hiddenHere.delete("payments");
  const setEvent = (event: FlowEvent) => hub.replace({ ...hub.data!, event });
  const editing = draft !== null;
  const areaText = e.areas.map((area) => area.name).join("\n");
  const leadsOf = (event: FlowEvent) => ({ productionLeadId: event.productionLeadId, assistantLeadIds: event.assistantLeadIds });
  const leadsChanged = leads !== null && JSON.stringify(leads) !== JSON.stringify(leadsOf(e));
  const dirty = editing && (JSON.stringify(draft) !== JSON.stringify(draftOf(e)) || (areas !== undefined && areas !== areaText) || leadsChanged);
  const set = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  const startEditing = (card = "event-details") => {
    setEditingCard(card);
    setEditError("");
    setAreas(undefined);
    setDraftVersion(e.updatedAt);
    setDraft(draftOf(e));
    setLeads(leadsOf(e));
  };
  const cancelEditing = async () => {
    if (dirty && !(await discardChanges())) return;
    setDraft(null);
    setLeads(null);
    setEditError("");
  };
  const saveEditing = async () => {
    if (!draft || focusInvalidTime()) return;
    if (!draft.title.trim() || !draft.date || !draft.startTime)
      return setEditError("Title, date and start time are required.");
    setSaving(true);
    setEditError("");
    try {
      const saved = await eventsApi.update(e.id, {
        ...draft,
        clientId: draft.clientId || null,
        guestCount: countOf(draft.guestCount),
        servingsCount: countOf(draft.servingsCount),
        // Left untouched, areas follow a newly picked venue (the API copies its).
        areas: areas === undefined ? undefined : areas.split("\n").map((area) => area.trim()).filter(Boolean),
        updatedAt: draftVersion ?? e.updatedAt,
      });
      setEvent(saved);
      if (leadsChanged && can("events.production_leads")) {
        try {
          await eventStaffApi.setProductionLeads(e.id, {
            productionLeadId: leads.productionLeadId,
            // Assistants need a primary (the API refuses them otherwise).
            assistantLeadIds: leads.productionLeadId ? leads.assistantLeadIds.filter((lead) => lead !== leads.productionLeadId) : [],
          });
        } catch (cause) {
          // The event's own fields saved; stay in Edit with the leads' error.
          setDraftVersion(saved.updatedAt);
          setDraft(draftOf(saved));
          setAreas(undefined);
          hub.reload();
          throw cause;
        }
      }
      setDraft(null);
      setLeads(null);
      // The client may have changed, so reload the whole hub, and the page's
      // "This record" cards (FLOW-388).
      hub.reload();
      void refreshCards();
    } catch (cause) {
      if (isStale(cause)) {
        // FLOW-186: start again from the current version.
        try {
          const current = await eventsApi.get(e.id);
          setEvent(current);
          setDraft(draftOf(current));
          setDraftVersion(current.updatedAt);
          setAreas(undefined);
          setEditError("This event changed since you opened it, so your changes weren't saved. The page now shows the current version: make your changes again and save.");
        } catch (reload) {
          setEditError((reload as Error).message);
        }
      } else setEditError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const textInput = (key: "address" | "dressCode", label: string) => (
    <input aria-label={label} value={draft?.[key] ?? ""} onChange={(event) => set(key, event.target.value)} />
  );
  const timeInput = (key: "startTime" | "endTime" | "arrivalTime", label: string) => (
    <TimeInput aria-label={label} value={draft?.[key] ?? ""}
      onChange={(event) => set(key, (event.target.value || (key === "startTime" ? "" : null)) as never)} />
  );
  const countInput = (key: "guestCount" | "servingsCount", label: string) => (
    <input aria-label={label} type="number" min={0} value={draft?.[key] ?? ""} onChange={(event) => set(key, event.target.value)} />
  );
  const listInput = (key: "eventType" | "serviceType" | "foodServiceStyle", label: string, list: ListKey) => (
    <ListSelect label={label} list={list} value={draft?.[key] ?? ""} onChange={(value) => set(key, value)} />
  );
  // Each fact: its label, its value, the field box it belongs to (Edit shows
  // only what the card shows, FLOW-255) and, for a stored field, its input in
  // Edit mode. Status changes in the Status panel, so it has
  // no input.
  type Fact = { label: string; value: ReactNode; field?: string; input?: ReactNode };
  const facts: Fact[] = [
    // FLOW-434 (A1: C): real start and end times, with a free-text note beside them.
    { label: "Date & time", value: <>{when(e)}{e.timeNote && <span className="event-time-note"> · {e.timeNote}</span>}</>, field: "date", input: draft && (
      <span className="info-item-inputs">
        <input aria-label="Date" type="date" value={draft.date} onChange={(event) => set("date", event.target.value)} />
        {timeInput("startTime", "Start time")}
        {timeInput("endTime", "End time")}
        <input aria-label="Time note" maxLength={200} value={draft.timeNote ?? ""} onChange={(event) => set("timeNote", event.target.value)} />
      </span>
    ) },
    // FLOW-350: outside Edit mode the client's name opens the client's page
    // (a record bubble, FLOW-662).
    { label: "Client", value: e.client ? <RecordBubble kind="client" id={e.client.id}>{e.client.name}</RecordBubble> : <T id="events.event-detail.no-client">No client</T>, field: "client", input: draft && (
      <EventClientInput clientId={draft.clientId} pocContactId={draft.pocContactId ?? null}
        onChange={(change) => setDraft((current) => (current ? { ...current, ...change } : current))} />
    ) },
    { label: "Venue", value: e.venue ? <RecordBubble kind="venue" id={e.venue.id}>{e.venue.name}</RecordBubble> : <T id="events.event-detail.no-venue">No venue</T>, field: "venue", input: draft && (
      <Dropdown aria-label="Venue" value={draft.venueId ?? ""} onChange={(event) => set("venueId", event.target.value || null)}>
        <option value="">No venue (use an address)</option>
        {venues.data?.map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
      </Dropdown>
    ) },
    { label: "Address", value: e.address || "—", field: "address", input: draft && textInput("address", "Address") },
    { label: "Areas", value: e.areas.map((area) => area.name).join(", ") || "—", input: draft && (
      <textarea aria-label="Areas, one per line" rows={3} value={areas ?? areaText} onChange={(event) => setAreas(event.target.value)} />
    ) },
    { label: "Event type", value: e.eventType || "—", field: "eventType", input: draft && listInput("eventType", "Event type", "event_type") },
    { label: "Service type", value: e.serviceType || "—", field: "serviceType", input: draft && listInput("serviceType", "Service type", "service_type") },
    { label: "Food service style", value: e.foodServiceStyle || "—", field: "foodServiceStyle", input: draft && listInput("foodServiceStyle", "Food service style", "food_service_style") },
    { label: "Guests", value: e.guestCount?.toString() ?? "—", field: "guestCount", input: draft && countInput("guestCount", "Guests") },
    { label: "Servings", value: e.servingsCount?.toString() ?? "—", field: "servingsCount", input: draft && countInput("servingsCount", "Servings") },
    { label: "Dress code", value: e.dressCode || "—", field: "dressCode", input: draft && (
      <>
        <input aria-label="Dress code" list="dress-code-presets" value={draft.dressCode ?? ""} onChange={(event) => set("dressCode", event.target.value)} />
        <ListSuggestions id="dress-code-presets" list="dress_code" />
      </>
    ) },
    { label: "Arrival at venue", value: e.arrivalTime ? time(e.arrivalTime) : "—", field: "arrivalTime", input: draft && timeInput("arrivalTime", "Arrival at venue") },
    // FLOW-418: picked when the record moved to Closing; editable here.
    { label: "Payment method", value: e.paymentMethod ? <LabelT id="labels.payment-method" value={e.paymentMethod}>{paymentMethodLabels[e.paymentMethod]}</LabelT> : "—", field: "paymentMethod", input: draft && (
      <Dropdown aria-label="Payment method" value={draft.paymentMethod ?? ""} onChange={(event) => set("paymentMethod", (event.target.value || null) as PaymentMethod | null)}>
        <option value="">—</option>
        {paymentMethods.map((method) => <option key={method} value={method}>{paymentMethodLabels[method]}</option>)}
      </Dropdown>
    ) },
    { label: "Documents", value: <EventDocsRow eventId={e.id} />, field: "documents" },
    // FLOW-666: the salesperson is changed in Edit, like every other field.
    // Only managers whose scope is every event pick one; for anyone else the
    // API keeps it, so they see it read-only.
    { label: "Salesperson", field: "assignedSalespersonId", value: <SalespersonName id={e.assignedSalespersonId} />,
      input: draft && actor && eventScope(actor) === "all" ? (
        <SalespersonPicker allowNone value={draft.assignedSalespersonId ?? null} onChange={(value) => set("assignedSalespersonId", value)} />
      ) : undefined },
    // FLOW-666: Production Lead and Assistants moved here from the Staffing card.
    { label: "Production Lead", field: "productionLeadId", value: <SalespersonName id={e.productionLeadId} empty={<T id="events.event-detail.no-production-lead">Not named</T>} />,
      input: leads && can("events.production_leads") ? (
        <Dropdown searchable aria-label="Production Lead" value={leads.productionLeadId ?? "none"}
          options={[
            // Part-time Staff can't be the primary, and staff without an
            // account can't receive its alerts (FLOW-270 A3).
            ...(staff.data ?? []).filter((member) => member.active && member.hasAccount && baseRole(member.role) !== "part_time_staff")
              .map((member) => ({ value: member.id, label: member.name })),
            { value: "none", label: noLead, text: noLead },
          ]}
          onValueChange={(value) => setLeads({ ...leads, productionLeadId: value === "none" ? null : value })} />
      ) : undefined },
    { label: "Assistants", field: "assistantLeadIds", value: e.assistantLeadIds.length
      ? <span className="event-assistants">{e.assistantLeadIds.map((lead) => <SalespersonName key={lead} id={lead} />)}</span> : "—",
      input: leads && can("events.production_leads") ? (
        <Dropdown multiple checkboxes searchable aria-label="Assistants" value={leads.assistantLeadIds}
          options={(staff.data ?? []).filter((member) => member.active && member.id !== leads.productionLeadId)
            .map((member) => ({ value: member.id, label: member.name, text: member.name }))}
          onValueChange={(value) => setLeads({ ...leads, assistantLeadIds: value })} />
      ) : undefined },
    { label: "Status", value: <LabelT id="labels.pipeline-status" value={e.status}>{statusLabels[e.status]}</LabelT> },
  ];
  // FLOW-388: Edit mode keeps the page's layout; each shown field box (in this
  // card or a "This record" card) becomes its input, from the facts above.
  const editor = draft
    ? recordFieldEditor({
        source: "events",
        inputs: {
          ...Object.fromEntries(facts.flatMap((fact) => (fact.field ? [[fact.field, fact.input ?? null]] : []))),
          title: <input aria-label="Event" value={draft.title} onChange={(event) => set("title", event.target.value)} />,
          startsAt: timeInput("startTime", "Start time"),
          endsAt: timeInput("endTime", "End time"),
          transportationNotes: <textarea aria-label="Transportation" rows={2} value={draft.transportationNotes} onChange={(event) => set("transportationNotes", event.target.value)} />,
          internalNotes: <textarea aria-label="Internal" rows={3} value={draft.internalNotes} onChange={(event) => set("internalNotes", event.target.value)} />,
          guestRestrictions: <textarea aria-label="Guest allergies & dietary restrictions" rows={3} maxLength={2000} value={draft.guestRestrictions ?? ""} onChange={(event) => set("guestRestrictions", event.target.value)} />,
          // The status changes in the Status panel (FLOW-388 AC6).
          status: null,
        },
        errors: editError && (!draft.title.trim() || !draft.date || !draft.startTime)
          ? { title: draft.title.trim() ? undefined : requiredText, date: draft.date && draft.startTime ? undefined : requiredText }
          : {},
      })
    : null;
  const editActions = (card: string) => canEdit && (!editing || editingCard === card) ? <div className="page-actions">
    {editing ? <><Button variant="outline" onClick={cancelEditing}><T id="events.event-detail.cancel">Cancel</T></Button><Button disabled={saving} onClick={() => void saveEditing()}><T id="events.event-detail.save">Save</T></Button></>
      : <Button variant="outline" onClick={() => startEditing(card)}><T id="events.event-detail.edit">Edit</T></Button>}
  </div> : null;
  const detailsOrder = ["date", "guestCount", "address", "serviceType", "assignedSalespersonId", "productionLeadId", "assistantLeadIds"];
  const shownFacts = detailsOrder.flatMap((field) => facts.filter((fact) => fact.field === field));
  const factGrid = (
    <div className="info-grid">
      {shownFacts.filter((fact) => !fact.field || (fieldAvailable("events", fact.field) && (!editing || shows(fact.field)))).map((fact) => (
        fact.field === "documents" ? <div key={fact.label} className="info-item">{fact.value}</div> :
        <InfoItem key={fact.label} label={<T id={`events.event-detail.${copySlug(fact.label)}`}>{fact.label}</T>}
          editing={editing && editingCard === "event-details"} input={fact.input ?? undefined}>
          {fact.value}
        </InfoItem>
      ))}
    </div>
  );
  // FLOW-429: the hub's Details section is three cards, each its own block
  // (moved, resized, styled and folded on its own): Event details, Notes and
  // the Communication log. Never combine cards into one block.
  // FLOW-350: Event details and Notes start open, the Communication log closed.
  const detailBlocks: { id: string; name: string; h: number; open: boolean; render: () => ReactNode }[] = [
    { id: "event-details", name: "Event details", h: 8, open: true, render: () => (
          // Edit mode shows the card as view mode does (FLOW-388): its saved
          // boxes become inputs; with none, the facts show their inputs.
          <RecordEditing source="events" editor={editingCard === "event-details" ? editor : null}><FieldCard cardKey="event-facts" source="events" row={e as unknown as Record<string, unknown>}
            title={<T id="events.event-detail.event-details">Event details</T>} action={editActions("event-details")}
            fields={detailsOrder}>
          <Section title={<T id="events.event-detail.event-details">Event details</T>} action={editActions("event-details")}>
            {factGrid}
            {e.venue && (
              <p>
                <Link to={`/venues/${e.venue.id}`}><T id="events.event-detail.open-venue">Open venue</T></Link>
              </p>
            )}
          </Section>
          </FieldCard></RecordEditing>
    ) },
    { id: "event-notes", name: "Notes", h: 2, open: false, render: () => (
          <Section title={<T id="events.event-detail.notes">Notes</T>} action={editActions("event-notes")}>
            {/* FLOW-531: the notes are one part of the card, restyled or moved as one. */}
            <LayoutItem id="events.event-detail.notes-body" name="Notes body"><div className="event-notes-body">
            {draft && editingCard === "event-notes" ? (
              <>
                <FormField label={<T id="events.event-detail.transportation">Transportation</T>}>
                  <textarea rows={2} value={draft.transportationNotes} onChange={(event) => set("transportationNotes", event.target.value)} />
                </FormField>
                <FormField label={<T id="events.event-detail.internal">Internal</T>}>
                  <textarea rows={3} value={draft.internalNotes} onChange={(event) => set("internalNotes", event.target.value)} />
                </FormField>
                {/* FLOW-621: shown read-only on the event's kitchen menu page. */}
                <FormField label={<T id="events.event-detail.guest-restrictions">Guest allergies & dietary restrictions</T>}>
                  <textarea rows={3} maxLength={2000} value={draft.guestRestrictions ?? ""} onChange={(event) => set("guestRestrictions", event.target.value)} />
                </FormField>
              </>
            ) : (
              <>
                <small><T id="events.event-detail.transportation">Transportation</T></small>
                <p>{e.transportationNotes || "—"}</p>
                <small><T id="events.event-detail.internal">Internal</T></small>
                <p>{e.internalNotes || "—"}</p>
                <small><T id="events.event-detail.guest-restrictions">Guest allergies & dietary restrictions</T></small>
                <p className="event-guest-restrictions">{e.guestRestrictions || "—"}</p>
              </>
            )}
            </div></LayoutItem>
          </Section>
    ) },
  ];
  // FLOW-350: every card folds. Client and Proposals start open; the rest
  // start closed (the Block wraps each section in FoldableSections below).
  const render: Partial<Record<HubSection, () => ReactNode>> = {
    client: () =>
      client && (
        <Section
          key="client"
          title={<T id="events.event-detail.client">Client</T>}
          action={editActions("client")}
        >
          {draft && editingCard === "client" && facts.find((fact) => fact.field === "client")?.input}
          <div className="contact-profile">
            <span className="avatar">{initials(client.name)}</span>
            <div>
              <strong><RecordBubble kind="client" id={client.id}>{client.name}</RecordBubble></strong>
              <small>
                {client.kind === "organization" ? <T id="events.event-detail.organization" values={{ value: client.tags.length ? ` · ${client.tags.join(", ")}` : "" }}>{"Organization{value}"}</T> : <T id="events.event-detail.person" values={{ value: client.tags.length ? ` · ${client.tags.join(", ")}` : "" }}>{"Person{value}"}</T>}
              </small>
            </div>
          </div>
          {client.contacts.map((contact) => (
            <div className="contact-profile" key={contact.id}>
              <span className="avatar">{initials(contact.name)}</span>
              <div>
                <strong>
                  {contact.name}
                  {contact.id === e.pocContactId && <T id="events.event-detail.point-of-contact">{" (point of contact)"}</T>}
                </strong>
                <small>
                  <LabelT id="labels.contact-role" value={contact.role}>{contactRoleLabels[contact.role]}</LabelT> · {hidden(contact.email)} ·{" "}
                  {contact.phone === null ? hidden(contact.phone) : formatPhone(contact.phone) || "—"}
                </small>
              </div>
            </div>
          ))}
        </Section>
      ),
    proposal: () => (
      <EventProposalsSection
        key={`proposal:${e.id}`}
        event={e}
        onEventChanged={() => hub.reload()}
      />
    ),
    production: () => <EventProductionSection key={`production:${e.id}`} eventId={e.id} />,
    staff: () => (
      <EventStaffSection
        key={`staff:${e.id}`}
        event={e}
        onEventChanged={() => hub.reload()}
      />
    ),
    kitchen_menu: () => (
      <EventKitchenMenuSection key={`kitchen-menu:${e.id}`} event={e} />
    ),
    payments: () => <EventPaymentsSection key={`payments:${e.id}`} event={e} />,
  };
  const statusBand = (      <div className="record-summary"><div>
          <div className="record-heading-meta">
            {/* FLOW-350: the status changes here, for Admin or the event's
                salesperson (any status, FLOW-56); others see the pill. */}
            {canChangeStatus ? (
              <StatusSelect
                label="Event status"
                value={e.status}
                includeEventStages
                options={eventStatusSchema.options}
                onChange={async (value) => {
                  setStatusError("");
                  const status = eventStatusSchema.parse(value);
                  // A record marked Lost keeps why (FLOW-375: the lead's lost reason).
                  // FLOW-667: it asks to confirm; the reason is optional.
                  let reason = "";
                  if (status === "lost") {
                    const answer = await confirmLost({ name: e.title });
                    if (answer === null) return;
                    reason = answer;
                  }
                  // FLOW-395: P Sent or Closed before the proposal is sent or
                  // the contract signed asks first.
                  // FLOW-418: Closing asks for an optional payment method.
                  await unsent.check(e.id, status, async ({ paymentMethod }) => {
                    try {
                      setEvent(await eventsApi.setStatus(e.id, { status, reason, paymentMethod }));
                    } catch (cause) {
                      setStatusError((cause as Error).message);
                    }
                  });
                }}
              />
            ) : (
              <StatusPill status={e.status} />
            )}
            {e.archivedAt && <span className="badge error"><T id="events.event-detail.archived">Archived</T></span>}
          </div>
          <ErrorText message={statusError} />
          {unsent.alert}
        </div></div>
  );
  return (
    <>
      {back}
      <div className="record-heading record-page-heading">
      <PageHeader pageKey="events.detail" title={e.title} titleAside={<>{statusBand}{cards.data && <EventCardsMenu eventId={e.id} state={cards.data} visibleIds={visibleIds} onChange={(next) => cards.replace(next)} />}</>}>
        <LayoutItem id="events.docs.menu" name="Documents"><EventDocsMenu eventId={e.id} /></LayoutItem>
        {/* FLOW-667: Archive (Restore once archived) is back on the event page. */}
        {canEdit && can("events.write") && <LayoutItem id="events.detail.more" name="More">
          <Dropdown aria-label="More" value="" summary={<T id="events.event-detail.more">More</T>}
            options={[e.archivedAt
              ? { value: "restore", label: <T id="events.event-detail.restore">Restore</T>, text: "Restore" }
              : { value: "archive", label: <T id="events.event-detail.archive">Archive</T>, text: "Archive" }]}
            onValueChange={(choice) => void (async () => {
              setStatusError("");
              try {
                if (choice === "archive" && await confirmArchive(e.title)) setEvent(await eventsApi.setArchived(e.id, true));
                if (choice === "restore") setEvent(await eventsApi.setArchived(e.id, false));
              } catch (cause) {
                setStatusError((cause as Error).message);
              }
            })()} />
        </LayoutItem>}
      </PageHeader>

      </div>
      <ErrorText message={editError} />
      {editing && <UnsavedLeaveGuard dirty={dirty} />}
      <RecordEditing source="events" editor={null}>
      <RecordPageLayout pageKey="events.detail">
      <PageGrid
        pageKey="events.detail"
        columns={{ columns: [["event-details", "proposal", "kitchen-menu", "drinks", "production", "payments"], ["client", "event-notes", "venue", "staff", "rental-pull-list", "bar-pull-list", "misc-pull-list"]], above: ["at-a-glance"], weights: [2, 1] }}
        record={{ source: "events", id: e.id, row: e as unknown as Record<string, unknown> }}
        // The hub's sections, as block ids (FLOW-277 key manifest).
        blockIds={["at-a-glance", "venue", "event-details", "event-notes", "client", "proposal", "payments", "rental-pull-list", "bar-pull-list", "misc-pull-list", "kitchen-menu", "drinks", "production", "staff"]}
        hiddenHere={hiddenHere}
        onVisibleIds={setVisibleIds}
      >
        {<Block id="at-a-glance" name="At a glance" h={4}><EventGlance event={e} /></Block>}
        {<Block id="venue" name="Venue" h={2}><FoldableSections defaultOpen={false}><Section title={<T id="events.event-detail.venue">Venue</T>} action={editActions("venue")}>
          {draft && editingCard === "venue" ? facts.find((fact) => fact.field === "venue")?.input : e.venue ? <RecordBubble kind="venue" id={e.venue.id}>{e.venue.name}</RecordBubble> : <T id="events.event-detail.no-venue">No venue</T>}
          <p>{e.address || "—"}</p>
        </Section></FoldableSections></Block>}
        {sections.filter((section) => ["details", "client", "proposal", "payments", "pull_list", "kitchen_menu", "production", "staff"].includes(section)).flatMap((section) => section === "details"
          ? detailBlocks.map((block) => (
            <Block key={block.id} id={block.id} name={block.name} h={block.h}>
              <div className="event-hub-section" data-hub-section={block.id === "event-details" ? "details" : block.id.replace(/-/g, "_")}>
                <FoldableSections defaultOpen={block.open}>{block.render()}</FoldableSections>
              </div>
            </Block>
          ))
          // FLOW-489: the pull list is three cards, one per list.
          : section === "pull_list"
          ? pullListKeys.filter((key) => pulls.error || pulls.data?.lists.some((each) => each.list === key)).map((key) => (
            <Block key={pullListCards[key]} id={pullListCards[key]} name={pullListLabels[key]} h={2}>
              <div className="event-hub-section" data-hub-section="pull_list" data-pull-list={key}>
                <FoldableSections defaultOpen={false}>
                  <EventPullListSection key={`${key}:${e.id}`} event={e} list={key} />
                </FoldableSections>
              </div>
            </Block>
          ))
          : render[section] ? [
            <Block key={section} id={section.replace(/_/g, "-")} name={hubSectionNames[section]} h={openByDefault.has(section) ? 6 : 2}>
              <div className="event-hub-section" data-hub-section={section}>
                <FoldableSections defaultOpen={openByDefault.has(section)}>{render[section]!()}</FoldableSections>
              </div>
            </Block>,
            // FLOW-487: Drinks sits with the Kitchen menu (Food & drinks).
            ...(section === "kitchen_menu" ? [
              <Block key="drinks" id="drinks" name="Drinks" h={2}>
                <div className="event-hub-section" data-hub-section="drinks">
                  <FoldableSections defaultOpen={false}><EventDrinksSection key={`drinks:${e.id}`} event={e} /></FoldableSections>
                </div>
              </Block>,
            ] : []),
          ] : [])}
      </PageGrid>
      </RecordPageLayout>
      </RecordEditing>

    </>
  );
}

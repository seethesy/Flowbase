import { discardChanges } from "../../components/shared/dialog";
import { TimeInput, focusInvalidTime } from "../../components/shared/time-input";
import { formatPhone } from "../../../shared/phone";
import { TrailBackLink } from "../../app/navigation-trail";
import { Allowed, usePermissions } from "../../app/permissions";
import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Pencil, Archive, RotateCcw } from "lucide-react";
import { contactRoleLabels, eventStatusSchema, type Client, type FlowEvent } from "../../../shared/core-records";
import { type HubSection } from "../../../shared/event-hub";
import { allPages, clientsApi, eventsApi, venuesApi } from "../../services/core";
import { preparationApi } from "../../services/preparation";
import { useResource } from "../../app/useResource";
import { useOpenFor } from "../../app/useOpenFor";
import { useDebounced } from "../../app/paging";
import { Button, Section, ConfirmationDialog, FoldableSections, FormField, InfoItem, LoadingSkeleton, ErrorText, UnsavedLeaveGuard } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { isStale } from "../../components/stale-reload";
import { ListSelect, ListSuggestions } from "../common/list-fields";
import type { ListKey } from "../../../shared/settings";
import { hidden, initials } from "../../components/record-display";
import { Attachments } from "../common/attachments";
import { CommunicationLog } from "../common/communications";
import { time } from "./event-format";
import { EventInventoryCard, type InventoryCard } from "./event-planning";
import { EventTruckSection } from "./event-trucks";
import { EventProductionSection } from "./production";
import { EventCloseoutSection } from "./event-closeout";
import { EventBeoSection } from "../beo/event-beo";
import { EventPaymentsSection } from "./event-payments";
import { EventStaffSection } from "./event-staff";
import { EventTimelineSection } from "./event-timeline";
import { EventKitchenMenuSection, EventPlanningProgressSection, EventPullListSection } from "./event-preparation";
import { EventCardsMenu } from "./event-cards-menu";
import { EventDrinksSection } from "./event-drinks";
import { pullListCards, pullListKeys, pullListLabels } from "../../../shared/pull-list";
import { EventProposalsSection } from "./event-proposals";
import { EventDocsRow } from "./event-docs";
import { EventTasksSection } from "../tasks/task-lists";
import { EventHistorySection } from "./event-activity";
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
import { useEventLeadCards } from "./event-lead";
import { formatBusinessDate } from "../../../shared/time";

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
  planning: "Planning progress",
  pull_list: "Pull list",
  kitchen_menu: "Kitchen menu",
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
const openByDefault: ReadonlySet<HubSection> = new Set(["client", "proposal"]);

// The API decides which sections the user may see; a section whose module doesn't
// exist yet is never listed.
export function EventDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const permissions = usePermissions();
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
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [areas, setAreas] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [archive, setArchive] = useOpenFor(id);
  const [statusError, setStatusError] = useState("");
  const unsent = useUnsentCheck();
  const requiredText = useCopy("events.event-detail.required", "Required.");
  // Edit shows the fields the page shows (FLOW-255): every one with the code
  // default, else the card's visible boxes.
  const shows = useShownFields("events.detail", "event-facts");
  const venues = useResource(["venues", "all"], () => allPages((cursor) => venuesApi.list({}, cursor)), {
    reference: true,
    enabled: draft !== null,
  });
  // A draft belongs to one event: opening another leaves Edit mode.
  const [draftFor, setDraftFor] = useState(id);
  if (draftFor !== id) {
    setDraftFor(id);
    setDraft(null);
    setEditError("");
  }
  // ?tab=<card> (Leads › Payment, the Docs card's Payment link) scrolls to that
  // card once the page has loaded (FLOW-379).
  const [params] = useSearchParams();
  const tab = params.get("tab");
  const loaded = Boolean(hub.data);
  useEffect(() => {
    if (!tab || !loaded) return;
    document.querySelector(`[data-hub-section="${CSS.escape(tab.replace(/-/g, "_"))}"]`)?.scrollIntoView({ block: "start" });
  }, [tab, loaded]);
  // FLOW-386: a lead is this record (FLOW-375), so its lead cards are here.
  // FLOW-436: the page's Edit edits the lead's fields too.
  const lead = useEventLeadCards(id, hub.data ? `${hub.data.event.updatedAt}:${hub.data.event.status}` : "", () => hub.reload(), draft !== null);
  const back = (
    <TrailBackLink to="/events/overview">
      <T id="events.event-detail.all-events">← All events</T>
    </TrailBackLink>
  );
  // FLOW-419: an old link to the proposal drawer (?proposal=<id>) lands on
  // the proposal's own page.
  const legacyProposal = legacyProposalRedirect(`?${params.toString()}`);
  if (legacyProposal) return <Navigate to={legacyProposal} replace />;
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
  const setEvent = (event: FlowEvent) => hub.replace({ ...hub.data!, event });
  const editing = draft !== null;
  const areaText = e.areas.map((area) => area.name).join("\n");
  const dirty = editing && (JSON.stringify(draft) !== JSON.stringify(draftOf(e)) || (areas !== undefined && areas !== areaText) || Boolean(lead?.edit.dirty));
  const set = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  const startEditing = () => {
    setEditError("");
    setAreas(undefined);
    setDraft(draftOf(e));
  };
  const cancelEditing = async () => {
    if (dirty && !(await discardChanges())) return;
    setDraft(null);
    setEditError("");
  };
  const saveEditing = async () => {
    if (!draft || focusInvalidTime()) return;
    if (!draft.title.trim() || !draft.date || !draft.startTime)
      return setEditError("Title, date and start time are required.");
    setSaving(true);
    setEditError("");
    try {
      await eventsApi.update(e.id, {
        ...draft,
        clientId: draft.clientId || null,
        guestCount: countOf(draft.guestCount),
        servingsCount: countOf(draft.servingsCount),
        // Left untouched, areas follow a newly picked venue (the API copies its).
        areas: areas === undefined ? undefined : areas.split("\n").map((area) => area.trim()).filter(Boolean),
        updatedAt: e.updatedAt,
      });
      // Then the lead's fields (FLOW-436), after the event's, whose save checks
      // the record hasn't changed. A failure shows on the Lead contact card and
      // keeps Edit open.
      try {
        await lead?.edit.save();
      } catch {
        hub.reload();
        return;
      }
      setDraft(null);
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
  // Edit mode. Status changes in the Status panel; Planning outputs is
  // calculated: neither has an input.
  type Fact = { label: string; value: ReactNode; field?: string; input?: ReactNode };
  const facts: Fact[] = [
    // FLOW-434 (A1: C): real start and end times, with a free-text note beside them.
    { label: "When", value: <>{when(e)}{e.timeNote && <span className="event-time-note"> · {e.timeNote}</span>}</>, field: "date", input: draft && (
      <span className="info-item-inputs">
        <input aria-label="Date" type="date" value={draft.date} onChange={(event) => set("date", event.target.value)} />
        {timeInput("startTime", "Start time")}
        {timeInput("endTime", "End time")}
        <input aria-label="Time note" maxLength={200} value={draft.timeNote ?? ""} onChange={(event) => set("timeNote", event.target.value)} />
      </span>
    ) },
    // FLOW-350: outside Edit mode the client's name opens the client's page.
    { label: "Client", value: e.client ? <Link to={`/clients/${e.client.id}`}>{e.client.name}</Link> : <T id="events.event-detail.no-client">No client</T>, field: "client", input: draft && (
      <EventClientInput clientId={draft.clientId} pocContactId={draft.pocContactId ?? null}
        onChange={(change) => setDraft((current) => (current ? { ...current, ...change } : current))} />
    ) },
    { label: "Venue", value: e.venue?.name ?? <T id="events.event-detail.no-venue">No venue</T>, field: "venue", input: draft && (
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
    { label: "Status", value: <LabelT id="labels.pipeline-status" value={e.status}>{statusLabels[e.status]}</LabelT> },
    ...(e.planningStaleAt ? [{ label: "Planning outputs", value: <T id="events.event-detail.needs-refresh-since" values={{ date: formatBusinessDate(e.planningStaleAt) }}>{"Needs refresh since {date}"}</T> }] : []),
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
          // The status changes in the Status panel (FLOW-388 AC6).
          status: null,
        },
        errors: editError && (!draft.title.trim() || !draft.date || !draft.startTime)
          ? { title: draft.title.trim() ? undefined : requiredText, date: draft.date && draft.startTime ? undefined : requiredText }
          : {},
      })
    : null;
  const factGrid = (
    <div className="info-grid">
      {facts.filter((fact) => !fact.field || (fieldAvailable("events", fact.field) && (!editing || shows(fact.field)))).map((fact) => (
        fact.field === "documents" ? <div key={fact.label} className="info-item">{fact.value}</div> :
        <InfoItem key={fact.label} label={<T id={`events.event-detail.${copySlug(fact.label)}`}>{fact.label}</T>}
          editing={editing} input={fact.input ?? undefined}>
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
    { id: "event-details", name: "Event details", h: 18, open: true, render: () => (
          // Edit mode shows the card as view mode does (FLOW-388): its saved
          // boxes become inputs; with none, the facts show their inputs.
          <FieldCard cardKey="event-facts" source="events" row={e as unknown as Record<string, unknown>}
            title={<T id="events.event-detail.event-details">Event details</T>}
            fields={["title", "date", "client", "venue", "address", "eventType", "serviceType", "foodServiceStyle", "guestCount", "servingsCount", "dressCode", "arrivalTime", "paymentMethod", "documents", "status"]}>
          <Section title={<T id="events.event-detail.event-details">Event details</T>}>
            {factGrid}
            {e.venue && (
              <p>
                <Link to={`/venues/${e.venue.id}`}><T id="events.event-detail.open-venue">Open venue</T></Link>
              </p>
            )}
          </Section>
          </FieldCard>
    ) },
    { id: "event-notes", name: "Notes", h: 10, open: true, render: () => (
          <Section title={<T id="events.event-detail.notes">Notes</T>}>
            {/* FLOW-531: the notes are one part of the card, restyled or moved as one. */}
            <LayoutItem id="events.event-detail.notes-body" name="Notes body"><div className="event-notes-body">
            {draft ? (
              <>
                <FormField label={<T id="events.event-detail.transportation">Transportation</T>}>
                  <textarea rows={2} value={draft.transportationNotes} onChange={(event) => set("transportationNotes", event.target.value)} />
                </FormField>
                <FormField label={<T id="events.event-detail.internal">Internal</T>}>
                  <textarea rows={3} value={draft.internalNotes} onChange={(event) => set("internalNotes", event.target.value)} />
                </FormField>
              </>
            ) : (
              <>
                <small><T id="events.event-detail.transportation">Transportation</T></small>
                <p>{e.transportationNotes || "—"}</p>
                <small><T id="events.event-detail.internal">Internal</T></small>
                <p>{e.internalNotes || "—"}</p>
              </>
            )}
            </div></LayoutItem>
          </Section>
    ) },
    // Its clients.read gate stays: without it the block isn't rendered.
    ...(permissions.can("clients.read") ? [{ id: "communication-log", name: "Communication log", h: 12, open: false, render: () => (
          <CommunicationLog target={{ eventId: e.id }} />
    ) }] : []),
  ];
  // FLOW-452: the Inventory section is four blocks, one per card. The first
  // keeps the old "inventory" block's place (shared/live-edit-renames.ts).
  const inventoryBlocks: { id: string; name: string; card: InventoryCard }[] = [
    { id: "equipment-holds", name: "Equipment holds", card: "holds" },
    { id: "rental-requests", name: "Vendor rental requests", card: "rentals" },
    { id: "consumable-needs", name: "Consumable needs", card: "needs" },
  ];
  // FLOW-350: every card folds. Client and Proposals start open; the rest
  // start closed (the Block wraps each section in FoldableSections below).
  const render: Partial<Record<HubSection, () => ReactNode>> = {
    client: () =>
      client && (
        <Section
          key="client"
          title={<T id="events.event-detail.client">Client</T>}
          action={<Link to={`/clients/${client.id}`}><T id="events.event-detail.open-client">Open client</T></Link>}
        >
          <div className="contact-profile">
            <span className="avatar">{initials(client.name)}</span>
            <div>
              <strong><Link to={`/clients/${client.id}`}>{client.name}</Link></strong>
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
    tasks: () => <EventTasksSection key={`tasks:${e.id}`} event={e} />,
    production: () => <EventProductionSection key={`production:${e.id}`} eventId={e.id} />,
    staff: () => (
      <EventStaffSection
        key={`staff:${e.id}`}
        event={e}
        onEventChanged={() => hub.reload()}
      />
    ),
    timeline: () => <EventTimelineSection key={`timeline:${e.id}`} event={e} />,
    planning: () => (
      <EventPlanningProgressSection
        key={`planning-progress:${e.id}`}
        event={e}
        onStarted={() => hub.reload()}
      />
    ),
    trucks: () => <EventTruckSection key={`trucks:${e.id}`} event={e} />,
    closeout: () => <EventCloseoutSection key={`closeout:${e.id}`} event={e} />,
    kitchen_menu: () => (
      <EventKitchenMenuSection key={`kitchen-menu:${e.id}`} event={e} />
    ),
    beo: () => <EventBeoSection key={`beo:${e.id}`} event={e} />,
    payments: () => <EventPaymentsSection key={`payments:${e.id}`} event={e} />,
    files: () => (
      <Attachments
        key="files"
        recordType="event"
        recordId={e.id}
        title="Event files"
      />
    ),
    history: () => (
      <EventHistorySection
        key={`history:${e.id}`}
        eventId={e.id}
        // A status change reloads the status history too (FLOW-350).
        version={`${e.updatedAt}:${e.status}`}
      />
    ),
  };
  return (
    <>
      {back}
      <div className="record-heading">
        <div>
          {/* FLOW-436: the record's warnings, in line with the title, to its right. */}
          <div className="record-title-line">
            <h1>{draft ? <input aria-label="Title" className="record-title-input" value={draft.title} onChange={(event) => set("title", event.target.value)} /> : e.title}</h1>
            {cards.data && (
              <EventCardsMenu eventId={e.id} state={cards.data} visibleIds={visibleIds} onChange={(next) => cards.replace(next)} />
            )}
            {lead?.warnings}
          </div>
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
                  let reason = "";
                  if (status === "lost") {
                    reason = window.prompt("Why was this lost?")?.trim() ?? "";
                    if (!reason) return;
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
        </div>
        {canEdit && editing && (
          <div className="page-actions">
            <Button variant="outline" onClick={cancelEditing}><T id="events.event-detail.cancel">Cancel</T></Button>
            <Button disabled={saving} onClick={() => void saveEditing()}><T id="events.event-detail.save">Save</T></Button>
          </div>
        )}
        {canEdit && !editing && (
          <div className="page-actions">
            <Allowed action="events.write">
              <Button variant="outline" onClick={startEditing}>
                <Pencil size={14} />
                <T id="events.event-detail.edit">Edit</T>
              </Button>
            </Allowed>
            {e.archivedAt ? (
              <Allowed action="events.write">
                <Button
                  variant="outline"
                  onClick={async () =>
                    setEvent(await eventsApi.setArchived(e.id, false))
                  }
                >
                  <RotateCcw size={14} />
                  <T id="events.event-detail.restore">Restore</T>
                </Button>
              </Allowed>
            ) : (
              <Allowed action="events.write">
                <Button variant="outline" onClick={() => setArchive(true)}>
                  <Archive size={14} />
                  <T id="events.event-detail.archive">Archive</T>
                </Button>
              </Allowed>
            )}
          </div>
        )}
      </div>
      <ErrorText message={editError} />
      {editing && <UnsavedLeaveGuard dirty={dirty} />}
      <RecordEditing source="events" editor={editor}>
      <PageGrid
        pageKey="events.detail"
        record={{ source: "events", id: e.id, row: e as unknown as Record<string, unknown> }}
        // The hub's sections, as block ids (FLOW-277 key manifest).
        blockIds={["lead-duplicates", "lead-contact", "lead-source", "lead-assignment", "lead-notes", "lead-payload", "event-details", "event-notes", "communication-log", "client", "proposal", "booking", "payments", "beo", "planning", "rental-pull-list", "bar-pull-list", "misc-pull-list", "kitchen-menu", "drinks", "equipment-holds", "rental-requests", "consumable-needs", "tasks", "production", "timeline", "staff", "trucks", "closeout", "files", "history"]}
        hiddenHere={hiddenHere}
        onVisibleIds={setVisibleIds}
      >
        {/* FLOW-386: the lead cards, for those who may see leads. */}
        {lead?.duplicates && <Block id="lead-duplicates" name="Possible duplicates" h={8}>{lead.duplicates}</Block>}
        {lead && <Block id="lead-contact" name="Lead contact" w={6} h={10}>{lead.contact}</Block>}
        {lead && <Block id="lead-source" name="Lead source" w={6} h={10}>{lead.source}</Block>}
        {lead && <Block id="lead-assignment" name="Salesperson" w={6} h={8}>{lead.assignment}</Block>}
        {lead && <Block id="lead-notes" name="Lead notes" w={6} h={10}>{lead.notes}</Block>}
        {lead?.payload && <Block id="lead-payload" name="Raw payload" h={8}>{lead.payload}</Block>}
        {sections.flatMap((section) => section === "details"
          ? detailBlocks.map((block) => (
            <Block key={block.id} id={block.id} name={block.name} h={block.h}>
              <div className="event-hub-section" data-hub-section={block.id === "event-details" ? "details" : block.id.replace(/-/g, "_")}>
                <FoldableSections defaultOpen={block.open}>{block.render()}</FoldableSections>
              </div>
            </Block>
          ))
          : section === "inventory"
          ? inventoryBlocks.map((block) => (
            <Block key={block.id} id={block.id} name={block.name} h={12}>
              <div className="event-hub-section" data-hub-section="inventory" data-inventory-card={block.card}>
                <FoldableSections defaultOpen={openByDefault.has(section)}>
                  <EventInventoryCard key={`${block.card}:${e.id}`} event={e} canEdit={canEdit} card={block.card} />
                </FoldableSections>
              </div>
            </Block>
          ))
          // FLOW-489: the pull list is three cards, one per list.
          : section === "pull_list"
          ? pullListKeys.filter((key) => pulls.error || pulls.data?.lists.some((each) => each.list === key)).map((key) => (
            <Block key={pullListCards[key]} id={pullListCards[key]} name={pullListLabels[key]} h={12}>
              <div className="event-hub-section" data-hub-section="pull_list" data-pull-list={key}>
                <FoldableSections defaultOpen={false}>
                  <EventPullListSection key={`${key}:${e.id}`} event={e} list={key} />
                </FoldableSections>
              </div>
            </Block>
          ))
          : render[section] ? [
            <Block key={section} id={section.replace(/_/g, "-")} name={hubSectionNames[section]} h={12}>
              <div className="event-hub-section" data-hub-section={section}>
                <FoldableSections defaultOpen={openByDefault.has(section)}>{render[section]!()}</FoldableSections>
              </div>
            </Block>,
            // FLOW-487: Drinks sits with the Kitchen menu (Food & drinks).
            ...(section === "kitchen_menu" ? [
              <Block key="drinks" id="drinks" name="Drinks" h={12}>
                <div className="event-hub-section" data-hub-section="drinks">
                  <FoldableSections defaultOpen={false}><EventDrinksSection key={`drinks:${e.id}`} event={e} /></FoldableSections>
                </div>
              </Block>,
            ] : []),
          ] : [])}
      </PageGrid>
      </RecordEditing>
      <ConfirmationDialog
        open={archive}
        onClose={() => setArchive(false)}
        title={<T id="events.event-detail.archive-this-event">Archive this event?</T>}
        onConfirm={async () => {
          await eventsApi.setArchived(e.id, true);
          setArchive(false);
          navigate("/events/overview");
        }}
      >
        <T id="events.event-detail.will-be-hidden-from-the" values={{ title: e.title }}>{"{title} will be hidden from the event list."}</T>
      </ConfirmationDialog>
    </>
  );
}

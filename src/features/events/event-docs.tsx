import { EventInvoiceStatus } from "../sales/invoices/invoice-status";
import { Link } from "react-router-dom";
import { useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { creatableEventDocTypes, type CreatableEventDocType, type EventDocLink, type EventDocType } from "../../../shared/event-hub";
import { useResource } from "../../app/useResource";
import { T, useCopy } from "../../app/copy";
import { ErrorText } from "../../components/shared";
import { eventsApi } from "../../services/core";
import "./event-docs.css";
import { Dropdown, type DropdownOption } from "../../components/ui/Dropdown";
import { useNavigate } from "react-router-dom";

const menuTypes = ["contract", "proposal", "payment", "beo", "invoice"] as const;
const isCreatable = (type: EventDocType): type is CreatableEventDocType =>
  (creatableEventDocTypes as readonly string[]).includes(type);

// FLOW-681: what a menu row does. A document opens; a missing Proposal, BEO or
// Invoice the viewer may make is created on click; anything else is "None yet"
// and disabled.
export function docMenuState(type: EventDocType, link: EventDocLink | undefined): "hidden" | "open" | "create" | "none" {
  if (!link?.allowed) return "hidden";
  if (link.url) return "open";
  return isCreatable(type) && link.creatable ? "create" : "none";
}

// The Documents menu in the event (and lead) page header (FLOW-447, FLOW-681).
export function EventDocsMenu({ eventId }: { eventId: string }) {
  const docs = useResource(["event-docs", eventId], () => eventsApi.docs(eventId));
  const navigate = useNavigate();
  const [creating, setCreating] = useState<CreatableEventDocType | null>(null);
  const [error, setError] = useState("");
  // A second click while the first is still making it does nothing here (the
  // server would answer the same document anyway).
  const busy = useRef(false);
  const name = (type: EventDocType) => (type === "proposal" ? <T id="events.docs.active-proposal">Active proposal</T> : labels[type]);
  const create = async (type: CreatableEventDocType) => {
    if (busy.current) return;
    busy.current = true;
    setCreating(type);
    setError("");
    try {
      const link = await eventsApi.ensureDoc(eventId, type);
      docs.reload();
      if (link.url) navigate(link.url);
    } catch (cause) {
      setError(`Couldn't create the ${failureNames[type]}: ${(cause as Error).message}`);
    } finally {
      busy.current = false;
      setCreating(null);
    }
  };
  return <span className="event-docs-menu"><Dropdown aria-label="Documents" value="" disabled={creating !== null}
    summary={creating
      ? <span className="event-docs-creating" role="status"><span className="loading-spinner event-doc-spinner" aria-hidden="true" /><T id="events.docs.creating">Creating…</T></span>
      : <T id="events.docs.title">Documents</T>}
    options={menuTypes.flatMap((type): DropdownOption[] => {
      const state = docMenuState(type, docs.data?.[type]);
      if (state === "hidden") return [];
      if (state === "create")
        return [{ value: type, text: `${type} not created yet`, label: <span className="event-doc-create">{name(type)} · <T id="events.docs.not-created">Not created yet</T>
          <Plus size={14} aria-hidden className="event-doc-create-icon" /><small className="muted"><T id="events.docs.click-to-create">Click to create</T></small></span> }];
      return [{ value: type, disabled: state === "none", label: <>{name(type)}{state === "none" && <> · <T id="events.docs.none-yet">None yet</T></>}</> }];
    })}
    onValueChange={(value) => {
      const type = value as EventDocType;
      const link = docs.data?.[type];
      if (link?.url) navigate(link.url);
      else if (isCreatable(type) && docMenuState(type, link) === "create") void create(type);
    }} />
    <ErrorText message={error || docs.error} /></span>;
}

const failureNames: Record<CreatableEventDocType, string> = { proposal: "proposal", beo: "BEO", invoice: "invoice" };

// The Event Details Documents row (FLOW-379, FLOW-447): Proposal, Contract,
// Payment and BEO as four equal buttons. One with a document opens its page in
// Flowbase (never a download); one with nothing attached yet is greyed out and
// does nothing. A type the viewer may not see is hidden.
const labels: Record<EventDocType, ReactNode> = {
  proposal: <T id="events.docs.proposal">Proposal</T>,
  contract: <T id="events.docs.contract">Contract</T>,
  payment: <T id="events.docs.payment">Payment</T>,
  beo: <T id="events.docs.beo">BEO</T>,
  invoice: <T id="events.docs.invoice">Invoice</T>,
};

// The row keeps its four buttons; the Invoice is in the menu (FLOW-681) and
// beside them as its status (EventInvoiceStatus).
const rowTypes = ["proposal", "contract", "payment", "beo"] as const;
type RowDocType = (typeof rowTypes)[number];

const missingIds: Record<RowDocType, string> = {
  proposal: "events.docs.missing.proposal",
  contract: "events.docs.missing.contract",
  payment: "events.docs.missing.payment",
  beo: "events.docs.missing.beo",
};

// FLOW-447: hidden when the viewer may not see the type, disabled when there
// is nothing to open yet, enabled otherwise.
export function docButtonState(link: EventDocLink | undefined): "hidden" | "disabled" | "enabled" {
  if (!link?.allowed) return "hidden";
  return link.url ? "enabled" : "disabled";
}

function DocButton({ type, link, missing }: { type: RowDocType; link: EventDocLink; missing: string }) {
  if (docButtonState(link) === "disabled")
    return <span className="btn btn-outline event-doc-button" data-doc={type} role="link" aria-disabled="true" title={missing}
      data-copy-id={missingIds[type]}>{labels[type]}</span>;
  return <Link className="btn btn-outline event-doc-button" data-doc={type} to={link.url!}>{labels[type]}</Link>;
}

export function EventDocsRow({ eventId }: { eventId: string }) {
  const docs = useResource(["event-docs", eventId], () => eventsApi.docs(eventId));
  const missing: Record<RowDocType, string> = {
    proposal: useCopy("events.docs.missing.proposal", "No proposal attached yet"),
    contract: useCopy("events.docs.missing.contract", "No contract attached yet"),
    payment: useCopy("events.docs.missing.payment", "No payment recorded yet"),
    beo: useCopy("events.docs.missing.beo", "No BEO attached yet"),
  };
  return (
    <div className="event-docs" aria-label="Event documents">
      <strong><T id="events.docs.title">Documents</T></strong>
      <EventInvoiceStatus eventId={eventId} />
      <ErrorText message={docs.error} />
      <nav className="event-docs-links" aria-label="Event document links">
        {rowTypes.map((type) => {
          const link = docs.data?.[type];
          return link && docButtonState(link) !== "hidden" ? <DocButton key={type} type={type} link={link} missing={missing[type]} /> : null;
        })}
      </nav>
    </div>
  );
}

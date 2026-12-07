import { EventInvoiceStatus } from "../sales/invoices/invoice-status";
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { eventDocTypes, type EventDocLink, type EventDocType } from "../../../shared/event-hub";
import { useResource } from "../../app/useResource";
import { T, useCopy } from "../../app/copy";
import { ErrorText } from "../../components/shared";
import { eventsApi } from "../../services/core";
import "./event-docs.css";
import { Dropdown } from "../../components/ui/Dropdown";
import { useNavigate } from "react-router-dom";

export function EventDocsMenu({ eventId }: { eventId: string }) {
  const docs = useResource(["event-docs", eventId], () => eventsApi.docs(eventId));
  const navigate = useNavigate();
  return <span><Dropdown aria-label="Documents" value="" summary={<T id="events.docs.title">Documents</T>}
    options={(["contract", "proposal", "payment", "beo"] as const).flatMap((type) => {
      const link = docs.data?.[type];
      if (!link?.allowed) return [];
      return [{ value: type, disabled: !link.url, label: <>{type === "proposal" ? <T id="events.docs.active-proposal">Active proposal</T> : labels[type]}{!link.url && <> · <T id="events.docs.none-yet">None yet</T></>}</> }];
    })}
    onValueChange={(type) => { const url = docs.data?.[type as EventDocType]?.url; if (url) navigate(url); }} />
    <ErrorText message={docs.error} /></span>;
}

// The Event Details Documents row (FLOW-379, FLOW-447): Proposal, Contract,
// Payment and BEO as four equal buttons. One with a document opens its page in
// Flowbase (never a download); one with nothing attached yet is greyed out and
// does nothing. A type the viewer may not see is hidden.
const labels: Record<EventDocType, ReactNode> = {
  proposal: <T id="events.docs.proposal">Proposal</T>,
  contract: <T id="events.docs.contract">Contract</T>,
  payment: <T id="events.docs.payment">Payment</T>,
  beo: <T id="events.docs.beo">BEO</T>,
};

const missingIds: Record<EventDocType, string> = {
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

function DocButton({ type, link, missing }: { type: EventDocType; link: EventDocLink; missing: string }) {
  if (docButtonState(link) === "disabled")
    return <span className="btn btn-outline event-doc-button" data-doc={type} role="link" aria-disabled="true" title={missing}
      data-copy-id={missingIds[type]}>{labels[type]}</span>;
  return <Link className="btn btn-outline event-doc-button" data-doc={type} to={link.url!}>{labels[type]}</Link>;
}

export function EventDocsRow({ eventId }: { eventId: string }) {
  const docs = useResource(["event-docs", eventId], () => eventsApi.docs(eventId));
  const missing: Record<EventDocType, string> = {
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
        {eventDocTypes.map((type) => {
          const link = docs.data?.[type];
          return link && docButtonState(link) !== "hidden" ? <DocButton key={type} type={type} link={link} missing={missing[type]} /> : null;
        })}
      </nav>
    </div>
  );
}

import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { eventDocTypes, type EventDocLink, type EventDocType } from "../../../shared/event-hub";
import { useResource } from "../../app/useResource";
import { T } from "../../app/copy";
import { ErrorText } from "../../components/shared";
import { eventsApi } from "../../services/core";
import "./event-docs.css";

// The Event Details "Docs" card (FLOW-379): Proposal, Contract, Payment and BEO
// side by side, each opening this event's own document. One with nothing to
// open yet, or that the viewer may not see, is muted and not clickable.
const labels: Record<EventDocType, ReactNode> = {
  proposal: <T id="events.docs.proposal">Proposal</T>,
  contract: <T id="events.docs.contract">Contract</T>,
  payment: <T id="events.docs.payment">Payment</T>,
  beo: <T id="events.docs.beo">BEO</T>,
};

function DocLink({ type, link, eventId }: { type: EventDocType; link: EventDocLink | undefined; eventId: string }) {
  return <span className="event-doc-item" data-doc={type}>
    {!link?.allowed || !link.url
      ? <><span>{labels[type]}</span><span className="event-doc-link--muted"><T id="events.docs.none-yet">None yet</T></span></>
      : link.external
        ? <a className="event-doc-link" href={link.url} target="_blank" rel="noreferrer">{labels[type]}</a>
        : <Link className="event-doc-link" to={link.url}>{labels[type]}</Link>}
    {type === "proposal" && Boolean(link?.more) && <Link to={`/events/${eventId}?tab=proposal`}><T id="events.docs.more" values={{ count: link!.more }}>{"+{count}"}</T></Link>}
  </span>;
}

export function EventDocsRow({ eventId }: { eventId: string }) {
  const docs = useResource(["event-docs", eventId], () => eventsApi.docs(eventId));
  return (
    <div className="event-docs" aria-label="Event documents">
      <strong><T id="events.docs.title">Documents</T></strong>
      <ErrorText message={docs.error} />
      <nav className="event-docs-links" aria-label="Event document links">
        {eventDocTypes.map((type) => <DocLink key={type} type={type} link={docs.data?.[type]} eventId={eventId} />)}
      </nav>
    </div>
  );
}

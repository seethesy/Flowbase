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

function DocLink({ type, link }: { type: EventDocType; link: EventDocLink | undefined }) {
  if (!link?.allowed || !link.url)
    return <span className="event-doc-link event-doc-link--muted" aria-disabled="true" data-doc={type}>{labels[type]}</span>;
  return link.external
    ? <a className="event-doc-link" data-doc={type} href={link.url} target="_blank" rel="noreferrer">{labels[type]}</a>
    : <Link className="event-doc-link" data-doc={type} to={link.url}>{labels[type]}</Link>;
}

export function EventDocsCard({ eventId }: { eventId: string }) {
  const docs = useResource(["event-docs", eventId], () => eventsApi.docs(eventId));
  return (
    <section className="event-docs" aria-label="Docs">
      <h2><T id="events.docs.title">Docs</T></h2>
      <ErrorText message={docs.error} />
      <nav className="event-docs-links" aria-label="Event documents">
        {eventDocTypes.map((type) => <DocLink key={type} type={type} link={docs.data?.[type]} />)}
      </nav>
    </section>
  );
}

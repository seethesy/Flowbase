import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { CalendarEvent } from "../../../shared/calendar";
import { Button, DetailDrawer } from "../../components/shared";
import { StatusPill } from "../../components/ui/status-pill";
import { usePermissions } from "../../app/permissions";
import { T } from "../../app/copy";
import { calendarWhen } from "./calendar-entries";

// The calendar's side panel (FLOW-265): the clicked event's status, date and
// time, client, venue, guests, owner and proposal, with ways into the event, its
// proposal (whoever may read proposals: Admin and sales by default), its BEO
// (whoever may read BEOs) and its lead.
//
// FLOW-409: Open event, Open proposal and Open BEO always show to those who may
// read them, also from the events table under the calendar. Without a proposal,
// Open proposal becomes Create proposal (for those who may write proposals,
// to the event's Proposal card) or a disabled "No proposal yet". Without a BEO,
// Open BEO goes to the event's BEO card, where it is generated (for those who
// may edit the event), or is a disabled "No BEO yet". Every button is a link, so
// a middle-click opens a new tab.
export function CalendarEventPanel({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  const { can } = usePermissions();
  const rows: [string, ReactNode, ReactNode][] = [
    ["date-time", <T id="calendar.event-panel.date-time">{"Date & time"}</T>, calendarWhen(event)],
    ["client", <T id="calendar.event-panel.client">Client</T>, event.clientName || "—"],
    ["venue", <T id="calendar.event-panel.venue">Venue</T>, event.venueName ?? "—"],
    ["guests", <T id="calendar.event-panel.guests">Guests</T>, event.guestCount ?? "—"],
    ["owner", <T id="calendar.event-panel.owner">Owner</T>, event.salespersonName ?? "—"],
    ...(can("proposals.read")
      ? [["proposal", <T id="calendar.event-panel.proposal">Proposal</T>, event.proposal?.title ?? "—"] as [string, ReactNode, ReactNode]]
      : []),
  ];
  const eventPath = `/events/${event.id}`;
  return (
    <DetailDrawer open onClose={onClose} title={event.title} description={<StatusPill status={event.status} />}>
      <dl className="panel-details">
        {rows.map(([key, label, value]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="panel-actions">
        <Button asChild><Link to={eventPath}><T id="calendar.event-panel.open-event">Open event</T></Link></Button>
        {can("proposals.read") && (
          event.proposal ? (
            <Button variant="outline" asChild><Link to={`${eventPath}?proposal=${event.proposal.id}`}><T id="calendar.event-panel.open-proposal">Open Proposal</T></Link></Button>
          ) : can("proposals.write") ? (
            <Button variant="outline" asChild><Link to={`${eventPath}?tab=proposal`}><T id="calendar.event-panel.create-proposal">Create proposal</T></Link></Button>
          ) : (
            <Button variant="outline" disabled><T id="calendar.event-panel.no-proposal">No proposal yet</T></Button>
          )
        )}
        {can("beos.read") && (
          event.beoId ? (
            <Button variant="outline" asChild><Link to={`${eventPath}/beo/${event.beoId}`}><T id="calendar.event-panel.open-beo">Open BEO</T></Link></Button>
          ) : can("events.write") ? (
            <Button variant="outline" asChild><Link to={`${eventPath}?tab=beo`}><T id="calendar.event-panel.open-beo">Open BEO</T></Link></Button>
          ) : (
            <Button variant="outline" disabled><T id="calendar.event-panel.no-beo">No BEO yet</T></Button>
          )
        )}
        {event.leadId && can("leads.read") && (
          <Button variant="outline" asChild><Link to={`/leads/${event.leadId}`}><T id="calendar.event-panel.open-lead">Open lead</T></Link></Button>
        )}
      </div>
    </DetailDrawer>
  );
}

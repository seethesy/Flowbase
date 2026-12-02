import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import type { EventDocLink, EventDocs } from "../../../shared/event-hub";
import { proposalPath } from "../../../shared/proposals";
import { can } from "../../../shared/policy";
import { canSeePayments } from "../../../shared/visibility";
import type { Db } from "../../db/client";
import {
  attachments,
  beos,
  contracts,
  paymentScheduleItems,
  payments,
  proposals,
} from "../../db/schema";
import { getEvent } from "./events";

// The Event Details Documents buttons (FLOW-379, FLOW-447): this event's Active
// proposal page, its latest signed contract in the document view, its payments
// (the event page's Payments card, A1: A) and its BEO. Every link is an app
// page, so opening never downloads. A type the viewer may not see is hidden.
const none = (allowed: boolean): EventDocLink => ({ allowed, url: null, external: false });

export async function getEventDocs(db: Db, actor: Actor, eventId: string): Promise<EventDocs> {
  const event = await getEvent(db, actor, eventId);
  const proposalAllowed = can(actor, "proposals.read");
  let proposal = none(proposalAllowed);
  let contract = none(proposalAllowed);
  if (proposalAllowed) {
    // FLOW-447 AC4: the Active proposal's page (FLOW-443; the newest proposal
    // for an event that has none marked).
    const [active] = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(and(eq(proposals.eventId, eventId), isNull(proposals.archivedAt)))
      .orderBy(desc(proposals.active), desc(proposals.createdAt), desc(proposals.id))
      .limit(1);
    const [proposalCount] = await db.select({ total: count() }).from(proposals)
      .where(and(eq(proposals.eventId, eventId), isNull(proposals.archivedAt)));
    if (active) proposal = { allowed: true, url: proposalPath(active.id), external: false, more: Math.max(0, proposalCount.total - 1) };
    // FLOW-447 AC2: the latest signed contract's file in the full-page
    // document view (FLOW-448), which shows it inline and never downloads.
    const [signedContract] = await db
      .select({ id: attachments.id, documentId: attachments.documentId })
      .from(contracts)
      .innerJoin(attachments, eq(attachments.id, contracts.attachmentId))
      .where(and(
        eq(contracts.eventId, eventId),
        isNull(contracts.archivedAt),
        isNotNull(contracts.attachmentId),
        isNull(attachments.archivedAt),
        eq(attachments.status, "ready"),
      ))
      .orderBy(desc(contracts.signedAt))
      .limit(1);
    if (signedContract) contract = { allowed: true, url: `/documents/${signedContract.documentId ?? signedContract.id}`, external: false };
  }

  const paymentAllowed = canSeePayments(actor, { assignedSalespersonId: event.assignedSalespersonId });
  let payment = none(paymentAllowed);
  if (paymentAllowed) {
    const [scheduled] = await db.select({ id: paymentScheduleItems.id }).from(paymentScheduleItems)
      .where(and(eq(paymentScheduleItems.eventId, eventId), isNull(paymentScheduleItems.archivedAt))).limit(1);
    const [received] = scheduled ? [] : await db.select({ id: payments.id }).from(payments)
      .where(and(eq(payments.eventId, eventId), isNull(payments.archivedAt))).limit(1);
    if (scheduled || received) payment = { allowed: true, url: `/events/${eventId}?tab=payments`, external: false };
  }

  const beoAllowed = can(actor, "beos.read");
  let beo = none(beoAllowed);
  if (beoAllowed) {
    const [row] = await db.select({ id: beos.id }).from(beos)
      .where(and(eq(beos.eventId, eventId), isNull(beos.archivedAt)))
      .orderBy(desc(beos.createdAt)).limit(1);
    if (row) beo = { allowed: true, url: `/events/${eventId}/beo/${row.id}`, external: false };
  }
  return { proposal, contract, payment, beo };
}

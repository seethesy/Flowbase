import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import type { EventDocLink, EventDocs } from "../../../shared/event-hub";
import { DOWNLOAD_URL_SECONDS } from "../../../shared/attachments";
import { can } from "../../../shared/policy";
import { canSeePayments } from "../../../shared/visibility";
import { fileStorage } from "../../attachments/storage";
import type { Bindings } from "../../bindings";
import type { Db } from "../../db/client";
import {
  attachments,
  beos,
  contracts,
  paymentScheduleItems,
  payments,
  proposals,
  proposalVersions,
} from "../../db/schema";
import { getEvent } from "./events";

// The Event Details "Docs" card (FLOW-379): this event's latest proposal file, its
// latest signed contract's file, its payments (the event page's Payments card)
// and its BEO. A type the viewer may not see gets no link (AC4).
const none = (allowed: boolean): EventDocLink => ({ allowed, url: null, external: false });

export async function getEventDocs(db: Db, actor: Actor, env: Partial<Bindings>, eventId: string, now = new Date()): Promise<EventDocs> {
  const event = await getEvent(db, actor, eventId);
  // Signed links need storage; without it the files can't be opened from here.
  const signer = (() => {
    try { return fileStorage(env); } catch { return null; }
  })();
  const signed = async (key: string | undefined) =>
    key && signer ? { url: await signer.downloadUrl(key, DOWNLOAD_URL_SECONDS, now), external: true } : null;

  const proposalAllowed = can(actor, "proposals.read");
  let proposal = none(proposalAllowed);
  let contract = none(proposalAllowed);
  if (proposalAllowed) {
    const [latest] = await db
      .select({ docx: proposalVersions.docx, pdf: proposalVersions.pdf })
      .from(proposals)
      .innerJoin(proposalVersions, eq(proposalVersions.id, proposals.currentVersionId))
      .where(and(eq(proposals.eventId, eventId), isNull(proposals.archivedAt)))
      .orderBy(desc(proposals.createdAt), desc(proposals.id))
      .limit(1);
    const file = await signed((latest?.pdf ?? latest?.docx)?.key);
    const [proposalCount] = await db.select({ total: count() }).from(proposals)
      .where(and(eq(proposals.eventId, eventId), isNull(proposals.archivedAt)));
    const more = Math.max(0, proposalCount.total - 1);
    if (file) proposal = { allowed: true, ...file, more };
    else if (proposalCount.total) proposal = { allowed: true, url: `/events/${eventId}?tab=proposal`, external: false, more };
    const [signedContract] = await db
      .select({ variants: attachments.variants })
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
    const original = signedContract?.variants.find((variant) => variant.name === "original") ?? signedContract?.variants[0];
    const contractFile = await signed(original?.key);
    if (contractFile) contract = { allowed: true, ...contractFile };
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

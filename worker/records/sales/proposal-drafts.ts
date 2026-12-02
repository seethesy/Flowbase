import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { uploadableProposalStages, DOCX_TYPE } from "../../../shared/proposals";
import {
  durationText,
  longDate,
  sameDraftValues,
  twelveHour,
  type DraftValues,
} from "../../../shared/proposal-drafts";
import { utcToBusinessTime } from "../../../shared/time";
import type { Bindings } from "../../bindings";
import type { Db, DbLike } from "../../db/client";
import {
  attachments,
  clientContacts,
  clients,
  events,
  proposals,
  proposalVersions,
  users,
  venues,
} from "../../db/schema";
import { addPricingTable, fillDocxTemplate, isPricingPlaceholder } from "./proposal-draft-docx";

// Generated proposal drafts (FLOW-376's generator, FLOW-377). A proposal with no
// uploaded file gets version 1 filled in from the Admin's proposal template
// (Documents › Templates). While the draft is still the current version, a change
// to the event's details makes a fresh draft version (FLOW-376 Q2, option A:
// "until someone edits the proposal", i.e. uploads a version of their own).

// At most this many drafts are made per request, so a large backlog can't slow
// the Proposals page down much; the rest follow on the next visits.
const DRAFTS_PER_REQUEST = 10;

// The proposal template: the newest ready Word file of type "template", preferring
// one whose name says "proposal".
export async function findProposalTemplate(db: DbLike) {
  const [row] = await db
    .select({ id: attachments.id, variants: attachments.variants, name: attachments.displayName, fileName: attachments.fileName })
    .from(attachments)
    .where(and(
      eq(attachments.docType, "template"),
      eq(attachments.status, "ready"),
      isNull(attachments.archivedAt),
      sql`lower(${attachments.fileName}) like '%.docx'`,
    ))
    .orderBy(
      desc(sql`(coalesce(${attachments.displayName}, '') || ' ' || ${attachments.fileName}) ilike '%proposal%'`),
      desc(attachments.createdAt),
    )
    .limit(1);
  const original = row?.variants.find((variant) => variant.name === "original") ?? row?.variants[0];
  return row && original ? { id: row.id, key: original.key } : null;
}

// What each record's draft is filled with (FLOW-398): its details, the point of
// contact's name, phone and email (else the person who inquired), and no date
// while the record has none yet.
export async function draftValuesFor(db: DbLike, eventIds: string[]) {
  const values = new Map<string, DraftValues>();
  if (!eventIds.length) return values;
  const poc = alias(clientContacts, "poc");
  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      address: events.address,
      guestCount: events.guestCount,
      venue: venues.name,
      client: clients.name,
      pocName: poc.name,
      pocPhone: poc.phone,
      pocEmail: poc.email,
      contactName: events.contactName,
      contactPhone: events.contactPhone,
      contactEmail: events.contactEmail,
      dateTbd: events.dateTbd,
      eventType: events.eventType,
      budgetCents: events.budgetCents,
      salesperson: users.name,
    })
    .from(events)
    .leftJoin(venues, eq(venues.id, events.venueId))
    .leftJoin(clients, eq(clients.id, events.clientId))
    .leftJoin(poc, eq(poc.id, events.pocContactId))
    .leftJoin(users, eq(users.id, events.assignedSalespersonId))
    .where(inArray(events.id, eventIds));
  for (const row of rows) {
    const start = utcToBusinessTime(row.startsAt);
    const end = row.endsAt ? utcToBusinessTime(row.endsAt) : null;
    const minutes = row.endsAt ? Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000) : 0;
    const guests = row.guestCount;
    const timed = !row.dateTbd;
    const dollars = row.budgetCents === null ? "" : (row.budgetCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    values.set(row.id, {
      eventTitle: row.title || "",
      clientName: row.pocName || row.client || row.contactName || "",
      phone: row.pocPhone || row.contactPhone || "",
      email: row.pocEmail || row.contactEmail || "",
      location: row.address || row.venue || "",
      guestCount: guests === null || guests === undefined ? "" : String(guests),
      date: timed ? longDate(start.date) : "",
      duration: minutes > 0 ? durationText(minutes) : "",
      startTime: timed ? twelveHour(start.time) : "",
      endTime: timed && end ? twelveHour(end.time) : "",
      time: !timed ? "" : end ? `${twelveHour(start.time)} – ${twelveHour(end.time)}` : twelveHour(start.time),
      eventType: row.eventType,
      budget: dollars ? "$" + dollars : "",
      salesperson: row.salesperson ?? "",
    });
  }
  return values;
}

const fileNameFor = (title: string) => `${title.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-") || "Proposal"}-draft.docx`;

// Makes the drafts the given proposals need: a first draft for one with no
// uploaded file, and a fresh one when the event's details changed under a draft
// that is still current. Does nothing without R2 read/write or a template.
export async function ensureProposalDrafts(db: Db, env: Partial<Bindings>, proposalIds: string[]) {
  const files = env.FILES;
  if (!files?.get || !files.put || !proposalIds.length) return;
  const rows = await db
    .select({
      id: proposals.id,
      eventId: proposals.eventId,
      title: proposals.title,
      stage: proposals.stage,
      currentVersionId: proposals.currentVersionId,
      draft: proposalVersions.draft,
      pricing: proposalVersions.pricing,
    })
    .from(proposals)
    .leftJoin(proposalVersions, eq(proposalVersions.id, proposals.currentVersionId))
    .where(and(inArray(proposals.id, proposalIds), isNull(proposals.archivedAt)));
  const open = rows.filter((row) => (uploadableProposalStages as readonly string[]).includes(row.stage)
    && (row.currentVersionId === null || row.draft !== null));
  if (!open.length) return;
  const values = await draftValuesFor(db, [...new Set(open.map((row) => row.eventId))]);
  const due = open
    .filter((row) => row.currentVersionId === null || !sameDraftValues(row.draft!.values, values.get(row.eventId) ?? {}))
    .slice(0, DRAFTS_PER_REQUEST);
  if (!due.length) return;
  const template = await findProposalTemplate(db);
  if (!template) return;
  const object = await files.get(template.key);
  if (!object) return;
  const templateBytes = new Uint8Array(await object.arrayBuffer());
  for (const row of due) {
    const filledWith = values.get(row.eventId) ?? {};
    const filled = fillDocxTemplate(templateBytes, filledWith);
    // FLOW-420: a version saved from the proposal page keeps its priced lines.
    const bytes = row.pricing ? addPricingTable(filled.bytes, row.pricing) : filled.bytes;
    const unfilled = row.pricing ? filled.unfilled.filter((label) => !isPricingPlaceholder(label)) : filled.unfilled;
    const versionId = crypto.randomUUID();
    const docx = {
      key: `proposal/${row.id}/${versionId}/proposal.docx`,
      fileName: fileNameFor(row.title),
      contentType: DOCX_TYPE,
      size: bytes.length,
    };
    await files.put(docx.key, Uint8Array.from(bytes).buffer, { httpMetadata: { contentType: DOCX_TYPE } });
    await db.transaction(async (tx) => {
      // Someone uploaded (or another request drafted) meanwhile: leave it.
      const [current] = await tx.select({ currentVersionId: proposals.currentVersionId, eventId: proposals.eventId, title: proposals.title })
        .from(proposals).where(eq(proposals.id, row.id)).for("update");
      if (!current || current.currentVersionId !== row.currentVersionId) return;
      const [{ last }] = await tx
        .select({ last: sql<number>`coalesce(max(${proposalVersions.number}), 0)::int` })
        .from(proposalVersions)
        .where(eq(proposalVersions.proposalId, row.id));
      await tx.insert(proposalVersions).values({
        id: versionId,
        proposalId: row.id,
        number: last + 1,
        status: "ready",
        docx,
        completedAt: new Date(),
        draft: { values: filledWith, unfilled },
        pricing: row.pricing,
      });
      await tx.update(proposals).set({ currentVersionId: versionId, sentAt: null, sentMethod: null }).where(eq(proposals.id, row.id));
      // The event's files list it, as an uploaded version (FLOW-123).
      const [lastDocument] = await tx.select({ versionNumber: attachments.versionNumber }).from(attachments)
        .where(eq(attachments.documentId, row.id)).orderBy(desc(attachments.versionNumber)).limit(1);
      await tx.insert(attachments).values({
        recordType: "event", recordId: current.eventId, group: "generated",
        fileName: docx.fileName, documentId: row.id, displayName: current.title,
        docType: "proposal", versionNumber: (lastDocument?.versionNumber ?? 0) + 1, status: "ready",
        variants: [{ name: "original", key: docx.key, contentType: docx.contentType, size: docx.size }],
      });
    });
  }
}

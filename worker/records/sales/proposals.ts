import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Actor } from "../../../shared/access";
import { isForward, pipelineStatuses, type PipelineStatus } from "../../../shared/pipeline";
import { DOWNLOAD_URL_SECONDS, UPLOAD_URL_SECONDS } from "../../../shared/attachments";
import {
  manualProposalTargets,
  proposalStageLabels,
  uploadableProposalStages,
  type Proposal,
  type ProposalDetail,
  type ProposalLibraryFile,
  type ProposalStage,
  type ProposalStageChangeEntry,
  type ProposalUploadTicket,
  type ProposalVersion,
  type proposalCreateSchema,
  type proposalInputSchema,
  type proposalStageChangeSchema,
  type proposalUploadSchema,
} from "../../../shared/proposals";
import { fileStorage } from "../../attachments/storage";
import { writeAudit } from "../../audit/log";
import type { Bindings } from "../../bindings";
import type { Db, DbLike } from "../../db/client";
import {
  attachments,
  contracts,
  events,
  leads,
  approvalRequests,
  proposalMappings,
  proposalVersionMappings,
  proposalChangeLog,
  proposals,
  proposalStageHistory,
  proposalVersions,
  users,
  type ProposalFile,
} from "../../db/schema";
import { ApiError, notFound } from "../../hono";
import { emitDomainEvent } from "../../jobs/queue";
import { eventScope } from "../../policy";
import { advanceEventStatus, findVisibleEvent, requireEventClient, visibleEvents } from "../events/events";
import { registerApprovalSubject, requestApproval } from "../inventory/approvals";
import { syncProposalRentalHolds } from "../inventory/reservations";
import { indexBy } from "../core/paging";
import { markPlanningStale } from "../events/planning-stale";
import { draftUnfinished } from "../../../shared/proposal-drafts";
import { ensureProposalDrafts, findProposalTemplate } from "./proposal-drafts";

// Proposals (FLOW-122) and their versions (FLOW-123). A proposal belongs to one
// event and is visible to whoever can open that event and read proposals.
type ProposalRow = typeof proposals.$inferSelect;

async function userNames(db: DbLike, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const rows = wanted.length
    ? await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, wanted))
    : [];
  return indexBy(rows, (row) => row.id);
}

async function toProposals(db: DbLike, rows: ProposalRow[]): Promise<Proposal[]> {
  if (!rows.length) return [];
  const versionIds = rows
    .map((row) => row.currentVersionId)
    .filter((id): id is string => !!id);
  const [names, current, approvals] = await Promise.all([
    userNames(
      db,
      rows.map((row) => row.assignedSalespersonId),
    ),
    versionIds.length
      ? db
          .select({ id: proposalVersions.id, number: proposalVersions.number, draft: proposalVersions.draft })
          .from(proposalVersions)
          .where(inArray(proposalVersions.id, versionIds))
      : Promise.resolve([]),
    versionIds.length ? db.select({ subjectId: approvalRequests.subjectId,
      status: approvalRequests.status, createdAt: approvalRequests.createdAt })
      .from(approvalRequests).where(and(eq(approvalRequests.subjectType, "proposal_version"),
        inArray(approvalRequests.subjectId, versionIds)))
      .orderBy(desc(approvalRequests.createdAt)) : Promise.resolve([]),
  ]);
  const numberOf = indexBy(current, (row) => row.id);
  const approvalOf = indexBy(approvals, (row) => row.subjectId);
  return rows.map((row) => ({
    id: row.id,
    eventId: row.eventId,
    clientId: row.clientId,
    title: row.title,
    assignedSalesperson: row.assignedSalespersonId
      ? (names.get(row.assignedSalespersonId) ?? {
          id: row.assignedSalespersonId,
          name: "",
        })
      : null,
    notes: row.notes,
    stage: row.stage,
    lostReason: row.lostReason,
    currentVersion:
      (row.currentVersionId && numberOf.get(row.currentVersionId)?.number) ||
      null,
    approvalStatus: row.currentVersionId ? approvalOf.get(row.currentVersionId)?.status ?? null : null,
    // FLOW-376 AC3: the current version is a generated draft that isn't complete.
    unfinished: (() => {
      const draft = row.currentVersionId ? numberOf.get(row.currentVersionId)?.draft : null;
      return draft ? draftUnfinished(draft) : false;
    })(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

// The proposal as an audit snapshot (FLOW-41): the salesperson by id.
async function proposalSnapshot(db: DbLike, id: string) {
  const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
  const [proposal] = await toProposals(db, [row]);
  const snapshot: Record<string, unknown> = {
    ...proposal,
    assignedSalespersonId: row.assignedSalespersonId,
  };
  delete snapshot.assignedSalesperson;
  return snapshot;
}

export async function findVisibleProposal(db: DbLike, actor: Actor, id: string) {
  const [row] = await db
    .select()
    .from(proposals)
    .where(and(eq(proposals.id, id), isNull(proposals.archivedAt)));
  if (!row) throw notFound("Proposal");
  // An event the actor can't open hides its proposals too.
  await findVisibleEvent(db, actor, row.eventId).catch((error: unknown) => {
    throw error instanceof ApiError && error.status === 404
      ? notFound("Proposal")
      : error;
  });
  return row;
}

// The event's proposals, oldest first.
export async function listProposals(
  db: Db,
  actor: Actor,
  eventId: string,
): Promise<Proposal[]> {
  await findVisibleEvent(db, actor, eventId);
  const rows = await db
    .select()
    .from(proposals)
    .where(and(eq(proposals.eventId, eventId), isNull(proposals.archivedAt)))
    .orderBy(asc(proposals.createdAt), asc(proposals.id));
  return toProposals(db, rows);
}

const file = async (
  storage: ReturnType<typeof fileStorage>,
  stored: ProposalFile,
  now: Date,
) => ({
  fileName: stored.fileName,
  size: stored.size,
  url: await storage.downloadUrl(stored.key, DOWNLOAD_URL_SECONDS, now),
});

// One proposal with its versions and stage history, both newest first. Download
// links are signed only when there is a version to download.
export async function getProposal(
  db: DbLike,
  actor: Actor,
  env: Partial<Bindings>,
  id: string,
  now = new Date(),
): Promise<ProposalDetail> {
  const row = await findVisibleProposal(db, actor, id);
  const [[proposal], versions, history, approvals, changes] = await Promise.all([
    toProposals(db, [row]),
    db
      .select()
      .from(proposalVersions)
      .where(
        and(
          eq(proposalVersions.proposalId, id),
          eq(proposalVersions.status, "ready"),
        ),
      )
      .orderBy(desc(proposalVersions.number)),
    db
      .select()
      .from(proposalStageHistory)
      .where(eq(proposalStageHistory.proposalId, id))
      .orderBy(desc(proposalStageHistory.createdAt), desc(proposalStageHistory.id)),
    db.select({ id: approvalRequests.id, status: approvalRequests.status, subjectId: approvalRequests.subjectId })
      .from(approvalRequests).where(and(eq(approvalRequests.subjectType, "proposal_version"), eq(approvalRequests.subjectId, row.currentVersionId ?? "00000000-0000-0000-0000-000000000000")))
      .orderBy(desc(approvalRequests.createdAt)).limit(1),
    db.select().from(proposalChangeLog).where(eq(proposalChangeLog.proposalId, id))
      .orderBy(desc(proposalChangeLog.createdAt), desc(proposalChangeLog.id)),
  ]);
  const names = await userNames(db, [
    ...versions.map((version) => version.createdBy),
    ...history.map((change) => change.createdBy),
    ...changes.map((change) => change.createdBy),
  ]);
  const person = (userId: string | null) =>
    userId ? (names.get(userId) ?? { id: userId, name: "" }) : null;
  const storage = versions.length ? fileStorage(env) : undefined;
  return {
    ...proposal,
    approval: approvals[0] ? { id: approvals[0].id, status: approvals[0].status, versionId: approvals[0].subjectId } : null,
    sentAt: row.sentAt?.toISOString() ?? null,
    sentMethod: row.sentMethod,
    changeLog: changes.map((change) => ({ id: change.id, versionId: change.versionId,
      path: change.path, oldValue: change.oldValue, newValue: change.newValue,
      actor: person(change.createdBy), at: change.createdAt.toISOString() })),
    versions: storage
      ? await Promise.all(
          versions.map(
            async (version): Promise<ProposalVersion> => ({
              id: version.id,
              number: version.number!,
              docx: await file(storage, version.docx, now),
              pdf: version.pdf ? await file(storage, version.pdf, now) : null,
              uploadedBy: person(version.createdBy),
              uploadedAt: version.completedAt!.toISOString(),
              sentAt: version.sentAt?.toISOString() ?? null,
              sentMethod: version.sentMethod,
              current: version.id === row.currentVersionId,
            }),
          ),
        )
      : [],
    history: history.map(
      (change): ProposalStageChangeEntry => ({
        id: change.id,
        from: change.fromStage,
        to: change.toStage,
        reason: change.reason,
        manual: change.manual,
        actor: person(change.createdBy),
        at: change.createdAt.toISOString(),
      }),
    ),
    urlsExpireAt: storage
      ? new Date(now.getTime() + DOWNLOAD_URL_SECONDS * 1000).toISOString()
      : null,
  };
}

// The Proposals library (FLOW-276): for each event the actor can open, the most
// recently uploaded ready version among its live proposals, with signed links.
export async function listProposalFiles(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  now = new Date(),
): Promise<ProposalLibraryFile[]> {
  // FLOW-360: every proposal the caller can open, with its latest uploaded
  // version when it has one.
  const listed = await db
    .select({
      proposalId: proposals.id,
      title: proposals.title,
      stage: proposals.stage,
      createdAt: proposals.createdAt,
      eventId: events.id,
      eventName: events.title,
    })
    .from(proposals)
    .innerJoin(events, eq(events.id, proposals.eventId))
    .where(and(isNull(proposals.archivedAt), isNull(events.archivedAt), visibleEvents(actor)))
    .orderBy(desc(proposals.createdAt), desc(proposals.id));
  if (!listed.length) return [];
  // FLOW-377: file-less proposals get a generated draft first (FLOW-376's
  // generator); a failure never keeps the list from loading.
  await ensureProposalDrafts(db, env, listed.map((row) => row.proposalId)).catch((error: unknown) => {
      console.error(JSON.stringify({ message: "proposal draft generation failed", error: String(error) }));
    });
  const perEvent = new Map<string, number>();
  for (const row of listed) perEvent.set(row.eventId, (perEvent.get(row.eventId) ?? 0) + 1);
  const versions = await db
    .select({
      proposalId: proposalVersions.proposalId,
      versionId: proposalVersions.id,
      number: proposalVersions.number,
      completedAt: proposalVersions.completedAt,
      docx: proposalVersions.docx,
      pdf: proposalVersions.pdf,
      draft: proposalVersions.draft,
    })
    .from(proposalVersions)
    .where(and(eq(proposalVersions.status, "ready"), inArray(proposalVersions.proposalId, listed.map((row) => row.proposalId))))
    .orderBy(desc(proposalVersions.completedAt), desc(proposalVersions.number));
  // Newest first, so the first row per proposal is the one shown.
  const latestOf = indexBy(versions, (row) => row.proposalId);
  const versionIds = [...latestOf.values()].map((row) => row.versionId);
  const approvals = versionIds.length ? await db.select({ subjectId: approvalRequests.subjectId, status: approvalRequests.status })
    .from(approvalRequests)
    .where(and(eq(approvalRequests.subjectType, "proposal_version"), inArray(approvalRequests.subjectId, versionIds)))
    .orderBy(desc(approvalRequests.createdAt)) : [];
  // indexBy keeps the first row: the newest request per version.
  const approvalOf = indexBy(approvals, (row) => row.subjectId);
  // Final: the client signed a contract for this exact version (FLOW-129).
  const signed = new Set(versionIds.length ? (await db.select({ versionId: contracts.versionId }).from(contracts)
    .where(and(inArray(contracts.versionId, versionIds), isNull(contracts.archivedAt))))
    .map((row) => row.versionId) : []);
  const storage = fileStorage(env);
  const rows = await Promise.all(listed.map(async (row): Promise<ProposalLibraryFile> => {
    const version = latestOf.get(row.proposalId);
    return {
      proposalId: row.proposalId,
      title: row.title,
      stage: row.stage,
      event: { id: row.eventId, name: row.eventName },
      versionId: version?.versionId ?? null,
      versionNumber: version?.number ?? null,
      uploadedAt: version?.completedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      docx: version?.docx ? await file(storage, version.docx, now) : null,
      pdf: version?.pdf ? await file(storage, version.pdf, now) : null,
      approved: version ? approvalOf.get(version.versionId)?.status === "approved" : false,
      final: version ? signed.has(version.versionId) : false,
      unfinished: version?.draft ? draftUnfinished(version.draft) : false,
      eventProposalCount: perEvent.get(row.eventId) ?? 1,
    };
  }));
  // Latest upload (or, without one, creation) first.
  return rows.sort((a, b) => (b.uploadedAt ?? b.createdAt).localeCompare(a.uploadedAt ?? a.createdAt));
}

// The salesperson a proposal is assigned to: whoever the caller names when they
// see every event, otherwise the caller (a salesperson works their own events).
const salespersonFor = (
  actor: Actor,
  named: string | null | undefined,
  fallback: string | null,
) =>
  eventScope(actor) === "all"
    ? named === undefined
      ? fallback
      : named
    : actor.userId;

// Inserts the proposal in Client communication, its first stage history row, its
// audit row and proposal.created inside the caller's transaction (lead conversion
// shares it, FLOW-163); returns the new id.
export async function insertProposal(
  tx: DbLike,
  actor: Actor,
  input: {
    eventId: string;
    clientId: string | null;
    title: string;
    assignedSalespersonId: string | null;
    notes: string;
  },
): Promise<string> {
  const [row] = await tx
    .insert(proposals)
    .values({
      ...input,
      stage: "p_creation",
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning({ id: proposals.id });
  await tx.insert(proposalStageHistory).values({
    proposalId: row.id,
    fromStage: null,
    toStage: "p_creation",
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });
  await writeAudit(tx, actor, {
    entityType: "proposal",
    entityId: row.id,
    action: "create",
    before: null,
    after: await proposalSnapshot(tx, row.id),
  });
  await emitDomainEvent(tx, {
    name: "proposal.created",
    entityId: row.id,
    data: { eventId: input.eventId },
  });
  return row.id;
}

export async function createProposal(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  input: z.output<typeof proposalCreateSchema>,
): Promise<ProposalDetail> {
  const event = await findVisibleEvent(db, actor, input.eventId);
  const id = await db.transaction((tx) =>
    insertProposal(tx, actor, {
      eventId: event.id,
      clientId: event.clientId,
      title: input.title,
      assignedSalespersonId: salespersonFor(
        actor,
        input.assignedSalespersonId,
        event.assignedSalespersonId,
      ),
      notes: input.notes,
    }),
  );
  return getProposal(db, actor, env, id);
}

// FLOW-376 AC1: a new event (made directly or by converting a lead) starts with
// one proposal, version 1 drafted from the Admin's proposal template. With no
// template (AC4) nothing is made; the Admin is prompted on Leads › Proposals.
// A failure here never undoes the event.
export async function draftNewEventProposal(db: Db, actor: Actor, env: Partial<Bindings>, eventId: string) {
  try {
    if (!env.FILES?.get || !env.FILES.put || !(await findProposalTemplate(db))) return;
    const [event] = await db.select({ id: events.id, title: events.title, clientId: events.clientId,
      salespersonId: events.assignedSalespersonId }).from(events).where(eq(events.id, eventId));
    if (!event) return;
    let live = await db.select({ id: proposals.id }).from(proposals)
      .where(and(eq(proposals.eventId, eventId), isNull(proposals.archivedAt)));
    if (!live.length) {
      const id = await db.transaction((tx) => insertProposal(tx, actor, {
        eventId, clientId: event.clientId, title: event.title, assignedSalespersonId: event.salespersonId, notes: "",
      }));
      live = [{ id }];
    }
    await ensureProposalDrafts(db, env, live.map((row) => row.id));
  } catch (error) {
    console.error(JSON.stringify({ message: "proposal draft at event creation failed", eventId, error: String(error) }));
  }
}

// FLOW-376 AC4: whether the Admin has uploaded a proposal template.
export async function proposalTemplateStatus(db: DbLike) {
  return { exists: (await findProposalTemplate(db)) !== null };
}

export async function updateProposal(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  id: string,
  input: z.output<typeof proposalInputSchema>,
): Promise<ProposalDetail> {
  const current = await findVisibleProposal(db, actor, id);
  await db.transaction(async (tx) => {
    const before = await proposalSnapshot(tx, id);
    await tx
      .update(proposals)
      .set({
        title: input.title,
        notes: input.notes,
        assignedSalespersonId: salespersonFor(
          actor,
          input.assignedSalespersonId,
          current.assignedSalespersonId,
        ),
        updatedBy: actor.userId,
      })
      .where(eq(proposals.id, id));
    await writeAudit(tx, actor, {
      entityType: "proposal",
      entityId: id,
      action: "update",
      before,
      after: await proposalSnapshot(tx, id),
    });
    await emitDomainEvent(tx, { name: "proposal.updated", entityId: id });
  });
  return getProposal(db, actor, env, id);
}

// Locked so two changes to the same proposal can't both succeed.
async function lockProposal(tx: DbLike, id: string) {
  const [row] = await tx
    .select()
    .from(proposals)
    .where(eq(proposals.id, id))
    .for("update");
  if (!row) throw notFound("Proposal");
  return row;
}

// Every stage change, by hand or by an action, records who, when and why in
// proposal_stage_history, writes the audit row and emits proposal.stage_changed
// (which the sales tracker, FLOW-117, follows), all in the caller's transaction.
async function changeStage(
  tx: DbLike,
  actor: Actor,
  current: ProposalRow,
  change: { to: ProposalStage; reason: string; manual: boolean },
) {
  const { to, reason, manual } = change;
  const before = await proposalSnapshot(tx, current.id);
  await tx
    .update(proposals)
    .set({
      stage: to,
      lostReason: to === "lost" ? reason : current.lostReason,
      updatedBy: actor.userId,
    })
    .where(eq(proposals.id, current.id));
  await tx.insert(proposalStageHistory).values({
    proposalId: current.id,
    fromStage: current.stage,
    toStage: to,
    reason,
    manual,
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });
  await writeAudit(tx, actor, {
    entityType: "proposal",
    entityId: current.id,
    action: "update",
    before,
    after: await proposalSnapshot(tx, current.id),
  });
  await emitDomainEvent(tx, {
    name: "proposal.stage_changed",
    entityId: current.id,
    data: { eventId: current.eventId, from: current.stage, to, reason, manual },
  });
  if (isForward(current.stage, to)) {
    const [event] = await tx.select({ status: events.status, leadId: events.leadId, clientId: events.clientId }).from(events).where(eq(events.id, current.eventId));
    if (event && event.status !== "lost" && event.status !== "finished") {
      const chain = pipelineStatuses.slice(0, -1);
      const start = chain.indexOf(event.status as PipelineStatus);
      const end = chain.indexOf(to);
      if (start >= 0) for (let index = start + 1; index <= end; index++)
        await advanceEventStatus(tx, current.eventId, chain[index], "Proposal status advanced");
    }
    if (event?.leadId) {
      const [lead] = await tx.select({ status: leads.status }).from(leads).where(eq(leads.id, event.leadId));
      if (lead && isForward(lead.status, to) && !(to === "closing" && !event.clientId))
        await tx.update(leads).set({ status: to, updatedBy: actor.userId }).where(eq(leads.id, event.leadId));
    }
  }
}

export async function markProposalSigned(tx: DbLike, actor: Actor, id: string) {
  const proposal = await lockProposal(tx, id);
  if (!proposal.sentAt) throw new ApiError(409, "INVALID_TRANSITION", "The proposal must be sent before signing.");
  if (isForward(proposal.stage, "closed")) await changeStage(tx, actor, proposal, { to: "closed", reason: "Contract signed", manual: false });
}

// A person moving a proposal (AC1): only between the manual stages, back to
// Revisions, or to Lost with a reason. Losing the event's last open proposal also
// moves the event to Lost (AC2); a signed proposal keeps the event too.
export async function changeProposalStage(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  id: string,
  input: z.output<typeof proposalStageChangeSchema>,
): Promise<ProposalDetail> {
  await findVisibleProposal(db, actor, id);
  await db.transaction(async (tx) => {
    const current = await lockProposal(tx, id);
    if (input.stage === "closing") {
      const [linked] = await tx.select({ leadId: events.leadId, clientId: events.clientId }).from(events)
        .where(eq(events.id, current.eventId));
      if (!linked?.clientId)
        throw new ApiError(409, "CLOSING_ACTION_REQUIRED", "Confirm Closing and link a client first.");
      if (linked?.leadId) {
        const [lead] = await tx.select({ status: leads.status }).from(leads)
          .where(eq(leads.id, linked.leadId));
        if (lead && lead.status !== "closing" && lead.status !== "closed")
          throw new ApiError(409, "CLOSING_ACTION_REQUIRED", "Confirm Closing on the linked lead first.");
      }
    }
    if (!manualProposalTargets(current.stage).includes(input.stage))
      throw new ApiError(
        409,
        "INVALID_TRANSITION",
        current.stage === input.stage
          ? `The proposal is already ${proposalStageLabels[input.stage]}.`
          : `A ${proposalStageLabels[current.stage]} proposal can't be moved to ${proposalStageLabels[input.stage]}.`,
        { allowed: manualProposalTargets(current.stage) },
      );
    await changeStage(tx, actor, current, {
      to: input.stage,
      reason: input.reason,
      manual: true,
    });
  });
  return getProposal(db, actor, env, id);
}

const uploadRefusal = (stage: ProposalStage) =>
  new ApiError(
    409,
    "INVALID_TRANSITION",
    stage === "p_sent"
      ? "This proposal was sent. Move it back to Revisions before uploading a new version."
      : `A ${proposalStageLabels[stage]} proposal takes no new versions.`,
  );
const mayUpload = (stage: ProposalStage) =>
  (uploadableProposalStages as readonly ProposalStage[]).includes(stage);

// Starts a version upload (FLOW-123): records it as pending and returns signed PUT
// URLs for the .docx and the optional PDF. Object keys are generated here; file
// names never become storage paths.
export async function startProposalUpload(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  id: string,
  input: z.output<typeof proposalUploadSchema>,
  now = new Date(),
): Promise<ProposalUploadTicket> {
  const storage = fileStorage(env);
  const proposal = await findVisibleProposal(db, actor, id);
  if (!mayUpload(proposal.stage)) throw uploadRefusal(proposal.stage);
  const versionId = crypto.randomUUID();
  const stored = (
    name: "docx" | "pdf",
    picked: { fileName: string; contentType: string; size: number },
  ): ProposalFile => ({
    key: `proposal/${id}/${versionId}/proposal.${name}`,
    fileName: picked.fileName,
    contentType: picked.contentType,
    size: picked.size,
  });
  const docx = stored("docx", input.docx!);
  const pdf = input.pdf ? stored("pdf", input.pdf) : null;
  await db.insert(proposalVersions).values({
    id: versionId,
    proposalId: id,
    docx,
    pdf,
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });
  const files = [
    { name: "docx" as const, file: docx },
    ...(pdf ? [{ name: "pdf" as const, file: pdf }] : []),
  ];
  return {
    versionId,
    uploads: await Promise.all(
      files.map(async ({ name, file }) => ({
        name,
        url: await storage.uploadUrl(
          file.key,
          file.contentType,
          file.size,
          UPLOAD_URL_SECONDS,
          now,
        ),
        headers: { "Content-Type": file.contentType },
      })),
    ),
    expiresAt: new Date(now.getTime() + UPLOAD_URL_SECONDS * 1000).toISOString(),
  };
}

// Completes the upload: with the R2 binding, each file must exist at its declared
// size first. The version takes the next number and becomes current, and the
// proposal moves to Finalized. A ready version is never changed again (AC2).
export async function completeProposalUpload(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  id: string,
  versionId: string,
): Promise<ProposalDetail> {
  await findVisibleProposal(db, actor, id);
  const [version] = await db
    .select()
    .from(proposalVersions)
    .where(
      and(eq(proposalVersions.id, versionId), eq(proposalVersions.proposalId, id)),
    );
  if (!version) throw notFound("Proposal version");
  if (version.status !== "pending")
    throw new ApiError(409, "ALREADY_UPLOADED", "This version was already uploaded.");
  if (env.FILES)
    for (const stored of [version.docx, version.pdf])
      if (stored) {
        const object = await env.FILES.head(stored.key);
        if (object?.size !== stored.size)
          throw notFound(`Uploaded file ${stored.fileName}`);
      }
  await db.transaction(async (tx) => {
    const current = await lockProposal(tx, id);
    if (!mayUpload(current.stage)) throw uploadRefusal(current.stage);
    const [{ last }] = await tx
      .select({ last: sql<number>`coalesce(max(${proposalVersions.number}), 0)::int` })
      .from(proposalVersions)
      .where(eq(proposalVersions.proposalId, id));
    const number = last + 1;
    const ready = await tx
      .update(proposalVersions)
      .set({
        status: "ready",
        number,
        completedAt: new Date(),
        updatedBy: actor.userId,
      })
      .where(
        and(
          eq(proposalVersions.id, versionId),
          eq(proposalVersions.status, "pending"),
        ),
      )
      .returning({ id: proposalVersions.id });
    if (!ready.length)
      throw new ApiError(409, "ALREADY_UPLOADED", "This version was already uploaded.");
    const before = await proposalSnapshot(tx, id);
    await tx
      .update(proposals)
      .set({ currentVersionId: versionId, sentAt: null, sentMethod: null, updatedBy: actor.userId })
      .where(eq(proposals.id, id));
    const [lastDocumentVersion] = await tx.select({ versionNumber: attachments.versionNumber }).from(attachments)
      .where(eq(attachments.documentId, id)).orderBy(desc(attachments.versionNumber)).limit(1);
    await tx.insert(attachments).values({
      recordType: "event", recordId: current.eventId, group: "generated",
      fileName: version.docx.fileName, documentId: id, displayName: current.title,
      docType: "proposal", versionNumber: (lastDocumentVersion?.versionNumber ?? 0) + 1, status: "ready",
      variants: [{ name: "original", key: version.docx.key, contentType: version.docx.contentType, size: version.docx.size }],
      createdBy: actor.userId, updatedBy: actor.userId,
    });
    if (number > 1) {
      const [event] = await tx.select({ status: events.status }).from(events).where(eq(events.id, current.eventId));
      if (["closed", "preparation", "finished"].includes(event.status))
        if (!(await markPlanningStale(tx, actor, current.eventId, `Proposal version ${number} uploaded`)))
          await tx.update(events).set({ planningStaleAt: new Date(), updatedBy: actor.userId }).where(eq(events.id, current.eventId));
    }
    await writeAudit(tx, actor, {
      entityType: "proposal",
      entityId: id,
      action: "update",
      before,
      after: await proposalSnapshot(tx, id),
    });
    await emitDomainEvent(tx, {
      name: "proposal.version_uploaded",
      entityId: id,
      data: { versionId, number },
    });
    // Uploading creates a new version; approval stays separate from pipeline status.
  });
  return getProposal(db, actor, env, id);
}

// Removes a pending version whose files never reached storage (FLOW-381), so a
// failed upload leaves nothing behind; only its uploader can cancel it, and a
// ready version is never removed (FLOW-123 AC2).
export async function cancelProposalUpload(
  db: Db,
  actor: Actor,
  env: Partial<Bindings>,
  id: string,
  versionId: string,
) {
  await findVisibleProposal(db, actor, id);
  const [version] = await db
    .select()
    .from(proposalVersions)
    .where(and(eq(proposalVersions.id, versionId), eq(proposalVersions.proposalId, id)));
  if (!version || version.createdBy !== actor.userId) throw notFound("Proposal version");
  if (version.status !== "pending")
    throw new ApiError(409, "ALREADY_UPLOADED", "This version was already uploaded.");
  try {
    await env.FILES?.delete([version.docx, version.pdf].flatMap((file) => (file ? [file.key] : [])));
  } catch {
    // A partly arrived object is left for the storage cleanup.
  }
  await db
    .delete(proposalVersions)
    .where(and(eq(proposalVersions.id, versionId), eq(proposalVersions.status, "pending")));
  return { id: versionId, cancelled: true as const };
}

registerApprovalSubject("proposal_version", {
  approverRole: "admin",
  onApproved: async (tx, _actor, request) => {
    const [version] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, request.subjectId));
    if (!version) throw notFound("Proposal version");
    const proposal = await lockProposal(tx, version.proposalId);
    if (proposal.currentVersionId !== version.id)
      throw new ApiError(409, "VERSION_CHANGED", "This proposal version is no longer awaiting approval.");
  },
  onRejected: async (tx, _actor, request, comment) => {
    const [version] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, request.subjectId));
    if (!version) throw notFound("Proposal version");
    const proposal = await lockProposal(tx, version.proposalId);
    if (proposal.currentVersionId !== version.id)
      throw new ApiError(409, "VERSION_CHANGED", "This proposal version is no longer awaiting approval.");
    if (proposal.assignedSalespersonId && proposal.assignedSalespersonId !== request.requesterId)
      await emitDomainEvent(tx, { name: "approval.decided", entityId: request.id,
        idempotencyKey: `proposal.rejected:${request.id}`, data: {
          recipientIds: [proposal.assignedSalespersonId], title: `Proposal rejected: ${proposal.title}`,
          body: comment, link: `/events/${proposal.eventId}?proposal=${proposal.id}`,
        } });
  },
});

export async function submitProposalForApproval(db: Db, actor: Actor, env: Partial<Bindings>, id: string) {
  await findVisibleProposal(db, actor, id);
  await db.transaction(async (tx) => {
    const proposal = await lockProposal(tx, id);
    if (proposal.stage === "lost" || !proposal.currentVersionId)
      throw new ApiError(409, "INVALID_TRANSITION", "Upload and review the current version first.");
    const [mapping] = await tx.select({ versionId: proposalMappings.versionId, data: proposalMappings.data })
      .from(proposalMappings).where(eq(proposalMappings.proposalId, id));
    if (mapping?.versionId !== proposal.currentVersionId)
      throw new ApiError(409, "MAPPING_REQUIRED", "Review and save the current version's mapping first.");
    const [pending] = await tx.select({ id: approvalRequests.id }).from(approvalRequests)
      .where(and(eq(approvalRequests.subjectType, "proposal_version"), eq(approvalRequests.subjectId, proposal.currentVersionId), eq(approvalRequests.status, "pending")));
    if (pending) throw new ApiError(409, "APPROVAL_PENDING", "This version already awaits approval.");
    const [version] = await tx.select({ number: proposalVersions.number, docx: proposalVersions.docx })
      .from(proposalVersions).where(eq(proposalVersions.id, proposal.currentVersionId));
    await requestApproval(tx, actor, { subjectType: "proposal_version", subjectId: proposal.currentVersionId,
      summary: `${proposal.title} · version ${version.number} · ${Object.entries(mapping.data.fields).map(([key, field]) => `${key}: ${field.value}`).join(", ")} · ${version.docx.fileName}`,
      link: `/events/${proposal.eventId}?proposal=${id}` });
  });
  return getProposal(db, actor, env, id);
}

export async function recordProposalSent(db: Db, actor: Actor, env: Partial<Bindings>, id: string, input: { sentAt: string; method: string }) {
  await findVisibleProposal(db, actor, id);
  await db.transaction(async (tx) => {
    const proposal = await lockProposal(tx, id);
    if (proposal.stage === "lost" || !proposal.currentVersionId)
      throw new ApiError(409, "INVALID_TRANSITION", "The current version must be approved before it is recorded as sent.");
    await requireEventClient(tx, proposal.eventId);
    const [approved] = await tx.select({ id: approvalRequests.id }).from(approvalRequests)
      .where(and(eq(approvalRequests.subjectType, "proposal_version"), eq(approvalRequests.subjectId, proposal.currentVersionId), eq(approvalRequests.status, "approved")));
    if (!approved) throw new ApiError(409, "APPROVAL_REQUIRED", "The current version must be approved.");
    const [mapping] = await tx.select({ data: proposalMappings.data, versionId: proposalMappings.versionId })
      .from(proposalMappings).where(eq(proposalMappings.proposalId, id));
    if (mapping?.versionId !== proposal.currentVersionId)
      throw new ApiError(409, "MAPPING_REQUIRED", "Review the current version's mapping first.");
    await tx.update(proposals).set({ sentAt: new Date(input.sentAt), sentMethod: input.method, updatedBy: actor.userId }).where(eq(proposals.id, id));
    await tx.update(proposalVersions).set({ sentAt: new Date(input.sentAt), sentMethod: input.method }).where(eq(proposalVersions.id, proposal.currentVersionId));
    if (isForward(proposal.stage, "p_sent"))
      await changeStage(tx, actor, proposal, { to: "p_sent", reason: `Sent by ${input.method}`, manual: false });
    const [version] = await tx.select({ number: proposalVersions.number }).from(proposalVersions).where(eq(proposalVersions.id, proposal.currentVersionId));
    const [priorVersion] = version.number && version.number > 1
      ? await tx.select({ id: proposalVersions.id }).from(proposalVersions)
        .where(and(eq(proposalVersions.proposalId, id), eq(proposalVersions.number, version.number - 1))) : [];
    const [priorMapping] = priorVersion ? await tx.select({ data: proposalVersionMappings.data })
      .from(proposalVersionMappings).where(eq(proposalVersionMappings.versionId, priorVersion.id)) : [];
    await syncProposalRentalHolds(tx, actor, proposal.eventId, mapping.data, priorMapping?.data ?? null);
  });
  return getProposal(db, actor, env, id);
}

import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import {
  emailTemplateInputSchema,
  seededEmailTemplates,
  type EmailAudience,
  type EmailFill,
  type EmailTemplate,
  type EmailTemplateInput,
} from "../../../shared/email-templates";
import { handleLabel } from "../../../shared/influencers";
import { formatBusinessDate, formatBusinessTime } from "../../../shared/time";
import { writeAudit } from "../../audit/log";
import type { Db, DbLike } from "../../db/client";
import { clientContacts, emailTemplates, events, users } from "../../db/schema";
import { ApiError, forbidden, notFound } from "../../hono";
import { can } from "../../policy";
import { findVisibleEvent, getEvent } from "../events/events";
import { addInfluencerActivity, getInfluencer } from "../home/influencers";
import { logCommunication } from "../sales/communications";
import { getCachedSettings } from "./settings";

// Settings › Templates › Email templates (FLOW-807). Clients templates are
// managed by Admins and Sales Managers (email_templates.manage), Influencers
// templates by Admins and marketing.write. A template is shared with everyone
// or kept to its owner. The seeded templates are written once each, the first
// time templates are read; a deleted one stays deleted.

type Row = typeof emailTemplates.$inferSelect;

export const canManageEmailTemplates = (actor: Actor, audience: EmailAudience) =>
  can(actor, audience === "clients" ? "email_templates.manage" : "marketing.write");
// Who may use (read) an audience's templates: anyone who can see clients, and
// everyone for influencers (Marketing is readable by all).
export const canUseEmailTemplates = (actor: Actor, audience: EmailAudience) =>
  can(actor, audience === "clients" ? "clients.read" : "marketing.read");

export async function ensureSeededEmailTemplates(db: DbLike) {
  const existing = await db.select({ seedKey: emailTemplates.seedKey }).from(emailTemplates);
  const have = new Set(existing.map((row) => row.seedKey));
  const missing = seededEmailTemplates.filter((seed) => !have.has(seed.key));
  if (!missing.length) return;
  await db.insert(emailTemplates).values(missing.map((seed) => ({
    name: seed.name, audience: seed.audience, subject: seed.subject, body: seed.body, shared: true, seedKey: seed.key,
  }))).onConflictDoNothing();
}

const toTemplate = (actor: Actor, row: Row, ownerName: string | null): EmailTemplate => ({
  id: row.id,
  name: row.name,
  audience: row.audience,
  subject: row.subject,
  body: row.body,
  shared: row.shared,
  ownerId: row.ownerId,
  ownerName,
  canEdit: canManageEmailTemplates(actor, row.audience) && (row.shared || row.ownerId === actor.userId),
  updatedAt: row.updatedAt.toISOString(),
});

// Shared templates and the viewer's own personal ones.
const visible = (actor: Actor) => or(eq(emailTemplates.shared, true), eq(emailTemplates.ownerId, actor.userId));

export async function listEmailTemplates(db: DbLike, actor: Actor, audience?: EmailAudience): Promise<EmailTemplate[]> {
  const audiences = (audience ? [audience] : (["clients", "influencers"] as const))
    .filter((one) => canUseEmailTemplates(actor, one) || canManageEmailTemplates(actor, one));
  if (audience && !audiences.length) throw forbidden();
  await ensureSeededEmailTemplates(db);
  const rows = await db
    .select({ row: emailTemplates, ownerName: users.name })
    .from(emailTemplates)
    .leftJoin(users, eq(users.id, emailTemplates.ownerId))
    .where(and(isNull(emailTemplates.archivedAt), visible(actor)))
    .orderBy(asc(emailTemplates.audience), asc(emailTemplates.name));
  return rows.filter(({ row }) => audiences.includes(row.audience)).map(({ row, ownerName }) => toTemplate(actor, row, ownerName));
}

async function findEditable(db: DbLike, actor: Actor, id: string) {
  const [row] = await db.select().from(emailTemplates)
    .where(and(eq(emailTemplates.id, id), isNull(emailTemplates.archivedAt), visible(actor)));
  if (!row) throw notFound("Email template");
  if (!canManageEmailTemplates(actor, row.audience)) throw forbidden();
  return row;
}

async function withOwner(db: DbLike, actor: Actor, row: Row) {
  const [owner] = row.ownerId ? await db.select({ name: users.name }).from(users).where(eq(users.id, row.ownerId)) : [];
  return toTemplate(actor, row, owner?.name ?? null);
}

const snapshot = (row: Row) => ({ name: row.name, audience: row.audience, subject: row.subject, shared: row.shared });

export async function createEmailTemplate(db: Db, actor: Actor, input: EmailTemplateInput): Promise<EmailTemplate> {
  const values = emailTemplateInputSchema.parse(input);
  if (!canManageEmailTemplates(actor, values.audience)) throw forbidden();
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(emailTemplates)
      .values({ ...values, ownerId: actor.userId, createdBy: actor.userId, updatedBy: actor.userId })
      .returning();
    await writeAudit(tx, actor, { entityType: "email_template", entityId: row.id, action: "create", before: null, after: snapshot(row) });
    return withOwner(tx, actor, row);
  });
}

export async function updateEmailTemplate(db: Db, actor: Actor, id: string, input: EmailTemplateInput): Promise<EmailTemplate> {
  const values = emailTemplateInputSchema.parse(input);
  return db.transaction(async (tx) => {
    const before = await findEditable(tx, actor, id);
    if (values.audience !== before.audience && !canManageEmailTemplates(actor, values.audience)) throw forbidden();
    // A seeded or someone else's shared template keeps its owner; making one
    // personal makes it the editor's.
    const ownerId = values.shared ? before.ownerId : actor.userId;
    const [row] = await tx.update(emailTemplates)
      .set({ ...values, ownerId, updatedBy: actor.userId })
      .where(eq(emailTemplates.id, id))
      .returning();
    await writeAudit(tx, actor, { entityType: "email_template", entityId: id, action: "update", before: snapshot(before), after: snapshot(row) });
    return withOwner(tx, actor, row);
  });
}

export async function archiveEmailTemplate(db: Db, actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    const before = await findEditable(tx, actor, id);
    await tx.update(emailTemplates).set({ archivedAt: new Date(), updatedBy: actor.userId }).where(eq(emailTemplates.id, id));
    await writeAudit(tx, actor, { entityType: "email_template", entityId: id, action: "archive", before: snapshot(before), after: snapshot(before) });
  });
}

// The Your fields: whoever is signed in and drafting, from their staff profile
// (the title is the one proposals print).
async function yourFill(db: DbLike, actor: Actor) {
  const [you] = await db.select({ name: users.name, email: users.email, mobile: users.mobile, title: users.proposalTitle })
    .from(users).where(eq(users.id, actor.userId));
  return { your_name: you?.name ?? "", your_email: you?.email ?? "", your_phone: you?.mobile ?? "", your_title: you?.title ?? "" };
}

// What an event or lead fills into a Clients template. The client's email is
// filled only for those who may see contact details (FLOW-688).
export async function emailFillForEvent(db: Db, actor: Actor, eventId: string): Promise<EmailFill> {
  if (!canUseEmailTemplates(actor, "clients")) throw forbidden();
  const event = await getEvent(db, actor, eventId);
  const [record] = await db.select({ contactName: events.contactName, contactEmail: events.contactEmail })
    .from(events).where(eq(events.id, eventId));
  const contacts = event.client
    ? await db.select({ id: clientContacts.id, name: clientContacts.name, email: clientContacts.email })
      .from(clientContacts)
      .where(and(eq(clientContacts.clientId, event.client.id), isNull(clientContacts.archivedAt)))
      .orderBy(asc(clientContacts.sortOrder))
    : [];
  const contact = contacts.find((one) => one.id === event.pocContactId) ?? contacts[0];
  const personName = contact?.name || record?.contactName || "";
  const email = contact?.email || record?.contactEmail || "";
  const [salesperson] = event.assignedSalespersonId
    ? await db.select({ name: users.name, email: users.email, mobile: users.mobile }).from(users).where(eq(users.id, event.assignedSalespersonId))
    : [];
  const settings = await getCachedSettings(db);
  const contactsShown = can(actor, "contacts.read");
  return {
    to: contactsShown ? email : "",
    values: {
      client_first_name: personName.trim().split(/\s+/)[0] ?? "",
      client_name: event.client?.name ?? personName,
      event_name: event.title,
      event_date: event.dateTbd ? "" : formatBusinessDate(event.date),
      event_time: event.dateTbd ? "" : formatBusinessTime(event.startTime),
      venue: event.venue?.name ?? "",
      guest_count: event.guestCount == null ? "" : String(event.guestCount),
      salesperson_name: salesperson?.name ?? "",
      salesperson_email: salesperson?.email ?? "",
      salesperson_phone: salesperson?.mobile ?? "",
      ...(await yourFill(db, actor)),
      company_name: settings.company.name,
      // No client-facing proposal link exists yet: the field stays highlighted
      // for the salesperson to paste one in.
      proposal_link: "",
    },
  };
}

// What an influencer fills into an Influencers template (FLOW-809). The
// handle is the largest channel's; the email is filled only for those who may
// see contact details. Event fields stay highlighted for the sender to type in.
export async function emailFillForInfluencer(db: Db, actor: Actor, influencerId: string): Promise<EmailFill> {
  if (!canUseEmailTemplates(actor, "influencers")) throw forbidden();
  const influencer = await getInfluencer(db, actor, influencerId);
  const you = await yourFill(db, actor);
  const settings = await getCachedSettings(db);
  return {
    to: influencer.email ?? "",
    values: {
      influencer_name: influencer.name,
      influencer_handle: influencer.largest ? handleLabel(influencer.largest.handle) : (influencer.channels[0] ? handleLabel(influencer.channels[0].handle) : ""),
      event_name: "",
      event_date: "",
      venue: "",
      ...you,
      // Templates saved before Your name was a field.
      sender_name: you.your_name,
      company_name: settings.company.name,
    },
  };
}

async function usableTemplate(db: Db, actor: Actor, id: string, audience: EmailAudience) {
  const [row] = await db.select().from(emailTemplates)
    .where(and(eq(emailTemplates.id, id), isNull(emailTemplates.archivedAt), visible(actor)));
  if (!row) throw notFound("Email template");
  if (row.audience !== audience) {
    throw new ApiError(400, "INVALID_REQUEST", audience === "clients"
      ? "Only Clients templates are drafted from an event."
      : "Only Influencers templates are drafted from an influencer.");
  }
  return row;
}

// Using a template notes "Email drafted from <template>" on the event's
// communication log, for those who can log there.
export async function noteEmailDrafted(db: Db, actor: Actor, id: string, eventId: string) {
  if (!can(actor, "clients.write")) throw forbidden();
  const row = await usableTemplate(db, actor, id, "clients");
  await findVisibleEvent(db, actor, eventId);
  return logCommunication(db, actor, { eventId, kind: "email", summary: `Email drafted from ${row.name}` });
}

// The same note on an influencer's activity (FLOW-809), for anyone who may
// read Marketing: drafting an email changes nothing else about the influencer.
export async function noteInfluencerEmailDrafted(db: Db, actor: Actor, id: string, influencerId: string) {
  if (!can(actor, "marketing.read")) throw forbidden();
  const row = await usableTemplate(db, actor, id, "influencers");
  await getInfluencer(db, actor, influencerId);
  return db.transaction((tx) => addInfluencerActivity(tx, actor, influencerId, "email", `Email drafted from ${row.name}`));
}

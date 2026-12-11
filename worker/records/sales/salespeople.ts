import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { salespersonRoleKeys } from "../../../shared/role-permissions";
import type { DbLike } from "../../db/client";
import { events, eventSalespeople, users } from "../../db/schema";
import { ApiError } from "../../hono";

// Who may be picked as a client's, lead's or event's salesperson (FLOW-793):
// active people with an account whose role may be a salesperson
// (salespersonRoleKeys in shared/role-permissions.ts: Admin, Sales Manager,
// Salesperson, Marketing, and custom roles based on them).
export const salespersonUsers = () =>
  and(inArray(users.role, salespersonRoleKeys()), eq(users.hasAccount, true),
    eq(users.status, "active"), isNull(users.archivedAt));

export type SalespersonRef = { id: string; name: string };

// FLOW-793: an event (a lead is an event) has a list of salespeople, in order
// (event_salespeople); the first is the lead salesperson, which
// events.assigned_salesperson_id mirrors. These helpers read and write the
// list; a row written only through the column is brought in step by the
// events_sync_salespeople trigger (migration 0183).

// Each event's salespeople, in order, by event id (no entry: none).
export async function salespeopleOf(db: DbLike, eventIds: readonly string[]): Promise<Map<string, SalespersonRef[]>> {
  const result = new Map<string, SalespersonRef[]>();
  if (!eventIds.length) return result;
  const rows = await db
    .select({ eventId: eventSalespeople.eventId, id: eventSalespeople.userId, name: users.name, email: users.email })
    .from(eventSalespeople)
    .leftJoin(users, eq(users.id, eventSalespeople.userId))
    .where(inArray(eventSalespeople.eventId, [...new Set(eventIds)]))
    .orderBy(asc(eventSalespeople.eventId), asc(eventSalespeople.position), asc(eventSalespeople.createdAt), asc(eventSalespeople.id));
  for (const row of rows) {
    const list = result.get(row.eventId) ?? [];
    // A user without a name shows as their email, as on the roster.
    list.push({ id: row.id, name: row.name?.trim() || row.email || "" });
    result.set(row.eventId, list);
  }
  return result;
}

// The ids of one event's salespeople, in order.
export async function salespersonIdsOf(db: DbLike, eventId: string): Promise<string[]> {
  return (await salespeopleOf(db, [eventId])).get(eventId)?.map((person) => person.id) ?? [];
}

// In a query on `events`: the event's salespeople as a JSON list of user ids,
// in order (for visibility checks on a row).
export const salespersonIdsSql = sql<string[]>`(select coalesce(json_agg(${eventSalespeople.userId} order by ${eventSalespeople.position}, ${eventSalespeople.createdAt}, ${eventSalespeople.id}), '[]'::json) from ${eventSalespeople} where ${eventSalespeople.eventId} = ${events.id})`;

// In a query on `events`: the row has this person among its salespeople.
export const hasSalesperson = (userId: string): SQL =>
  sql`exists (select 1 from ${eventSalespeople} where ${eventSalespeople.eventId} = ${events.id} and ${eventSalespeople.userId} = ${userId})`;
// ... any of these people.
export const hasAnySalesperson = (userIds: readonly string[]): SQL =>
  userIds.length
    ? sql`exists (select 1 from ${eventSalespeople} where ${eventSalespeople.eventId} = ${events.id} and ${inArray(eventSalespeople.userId, [...userIds])})`
    : sql`false`;
// ... no salesperson at all.
export const noSalesperson: SQL = sql`not exists (select 1 from ${eventSalespeople} where ${eventSalespeople.eventId} = ${events.id})`;
// ... a salesperson whose name holds the text (`match` is a `contains` SQL on users.name).
export const salespersonNamed = (match: (column: typeof users.name) => SQL): SQL =>
  sql`exists (select 1 from ${eventSalespeople} join ${users} on ${users.id} = ${eventSalespeople.userId} where ${eventSalespeople.eventId} = ${events.id} and ${match(users.name)})`;

export const invalidSalesperson = () =>
  new ApiError(400, "INVALID_OWNER", "Choose active people whose role is Admin, Sales Manager, Salesperson or Marketing.");

// Each id once, in the order first seen.
export const distinctIds = (ids: readonly string[]) => [...new Set(ids)];

// Checks that every id may be a salesperson (400 INVALID_OWNER otherwise).
export async function requireSalespeople(db: DbLike, userIds: readonly string[]) {
  const ids = distinctIds(userIds);
  if (!ids.length) return;
  const found = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), salespersonUsers()));
  if (found.length !== ids.length) throw invalidSalesperson();
}

// Replaces the event's list with these people, in this order, and sets the
// column to the first (null for none). Inside the caller's transaction, with
// the event locked. Returns the ids before and after; the caller audits.
// `validate` checks the people against salespersonUsers (off for writes that
// copy an existing salesperson, such as a client's).
export async function writeEventSalespeople(
  tx: DbLike,
  actor: Actor | null,
  eventId: string,
  userIds: readonly string[],
  options: { validate?: boolean } = {},
): Promise<{ previous: string[]; next: string[] }> {
  const next = distinctIds(userIds);
  if (options.validate) await requireSalespeople(tx, next);
  const previous = await salespersonIdsOf(tx, eventId);
  if (previous.join(",") !== next.join(",")) {
    await tx.delete(eventSalespeople).where(eq(eventSalespeople.eventId, eventId));
    if (next.length)
      await tx.insert(eventSalespeople).values(next.map((userId, position) => ({
        eventId, userId, position, createdBy: actor?.userId ?? null, updatedBy: actor?.userId ?? null,
      })));
  }
  // The column mirrors the first entry; the trigger sees them agree and does
  // nothing. Written even when the list is unchanged, so a stale column heals.
  await tx.update(events).set({ assignedSalespersonId: next[0] ?? null, ...(actor && { updatedBy: actor.userId }) })
    .where(and(eq(events.id, eventId), sql`${events.assignedSalespersonId} is distinct from ${next[0] ?? null}::uuid`));
  return { previous, next };
}

// Makes this person the lead salesperson, keeping the others after them
// (a proposal's Salesperson, FLOW-395); null leaves no one.
export async function setLeadSalesperson(tx: DbLike, actor: Actor | null, eventId: string, userId: string | null) {
  const current = await salespersonIdsOf(tx, eventId);
  const next = userId === null ? [] : [userId, ...current.filter((id) => id !== userId)];
  return writeEventSalespeople(tx, actor, eventId, next);
}

import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { allocatedEventStatuses, requiredQuantity } from "../../../shared/allocation";
import {
  drinkQuantity,
  splitAcrossBackups,
  type EventDrinkRow,
  type EventDrinks,
  type EventDrinksValue,
} from "../../../shared/drinks";
import { can } from "../../../shared/policy";
import { utcToBusinessTime } from "../../../shared/time";
import type { Db, DbLike } from "../../db/client";
import { eventDrinks, eventRequirements, events, inventoryStock } from "../../db/schema";
import { ApiError, forbidden } from "../../hono";
import { onOrderFor, replaceRequirements } from "../inventory/allocations";
import { barItemsById, packageRows } from "../inventory/drink-packages";
import { findVisibleEvent, lockVisibleEvent } from "./events";
import { hiddenCardsOf } from "./event-cards";
import type { BeoContent } from "../../../shared/beo";

// An event's Drinks card (FLOW-487). The event picks drink packages (FLOW-484);
// each line's quantity comes from its amount rule and the guest count (servings
// when set, else guests), rounded up, unless changed by hand on this event. A
// primary's shortfall against its projected stock is taken from its backups in
// order. The card's items are the event's bar requirements (source "bar"),
// replacing the old Bar plan (FLOW-170).

type EventRow = typeof events.$inferSelect;
const emptyValue: EventDrinksValue = { packages: [], extras: [] };
const round = (value: number) => Math.round(value * 10_000) / 10_000;

const guestsOf = (event: { servingsCount: number | null; guestCount: number | null }) =>
  event.servingsCount ?? event.guestCount ?? 0;

async function savedValue(db: DbLike, eventId: string): Promise<EventDrinksValue> {
  const [row] = await db.select({ value: eventDrinks.value }).from(eventDrinks).where(eq(eventDrinks.eventId, eventId));
  return row?.value ?? emptyValue;
}

// Each item's projected stock for the event: on hand, plus orders due by the
// event date, minus what other allocated events dated on or before it need.
export async function projectedStock(db: DbLike, itemIds: string[], event: EventRow): Promise<Map<string, number>> {
  const ids = [...new Set(itemIds)];
  const result = new Map<string, number>();
  if (!ids.length) return result;
  const eventDate = utcToBusinessTime(event.startsAt).date;
  const [stock, others] = await Promise.all([
    db
      .select({ itemId: inventoryStock.itemId, total: sql<string>`coalesce(sum(${inventoryStock.quantity}), 0)` })
      .from(inventoryStock)
      .where(and(inArray(inventoryStock.itemId, ids), isNull(inventoryStock.archivedAt)))
      .groupBy(inventoryStock.itemId),
    db
      .select({ line: eventRequirements, guestCount: events.guestCount, startsAt: events.startsAt })
      .from(eventRequirements)
      .innerJoin(events, eq(events.id, eventRequirements.eventId))
      .where(
        and(
          inArray(eventRequirements.itemId, ids),
          ne(eventRequirements.eventId, event.id),
          isNull(eventRequirements.archivedAt),
          isNull(events.archivedAt),
          inArray(events.status, [...allocatedEventStatuses]),
        ),
      ),
  ]);
  const onHand = new Map(stock.map((row) => [row.itemId, Number(row.total)]));
  const taken = new Map<string, number>();
  for (const { line, guestCount, startsAt } of others)
    if (utcToBusinessTime(startsAt).date <= eventDate)
      taken.set(line.itemId, round((taken.get(line.itemId) ?? 0) + requiredQuantity(line, guestCount)));
  for (const itemId of ids) {
    const inbound = (await onOrderFor(db, itemId))
      .filter((order) => order.expectedDelivery !== null && order.expectedDelivery <= eventDate)
      .reduce((sum, order) => sum + order.quantity, 0);
    result.set(itemId, Math.max(0, round((onHand.get(itemId) ?? 0) + inbound - (taken.get(itemId) ?? 0))));
  }
  return result;
}

// The card as the event saved it, worked out for its guest count and stock.
async function computeDrinks(db: DbLike, event: EventRow, value: EventDrinksValue) {
  const guests = guestsOf(event);
  const packages = await packageRows(db, value.packages.map((each) => each.packageId));
  const byId = new Map(packages.map((row) => [row.id, row]));
  const itemIds = [
    ...packages.flatMap((row) => row.lines.flatMap((line) => [line.itemId, ...line.backups])),
    ...value.extras.map((extra) => extra.itemId),
  ];
  const [items, stock] = await Promise.all([barItemsById(db, itemIds), projectedStock(db, itemIds, event)]);
  const item = (id: string) => items.get(id) ?? { id, name: "Removed item", unit: "", archived: true };
  // Stock left for the event as each line takes its share, so two lines that
  // draw on one item don't both count its whole stock.
  const left = new Map(stock);
  const available = (id: string) => (left.has(id) ? left.get(id)! : null);
  const take = (id: string, quantity: number) => {
    if (left.has(id)) left.set(id, Math.max(0, round(left.get(id)! - quantity)));
  };
  const shownPackages = value.packages.flatMap((saved) => {
    const row = byId.get(saved.packageId);
    if (!row) return [];
    const rows: EventDrinkRow[] = [];
    for (const line of row.lines) {
      if (saved.removed.includes(line.itemId)) continue;
      const hand = saved.quantities[line.itemId];
      const needed = hand ?? drinkQuantity(line.amount, guests);
      const chain = [line.itemId, ...line.backups];
      const split = splitAcrossBackups(needed, chain.map(available));
      chain.forEach((id, index) => take(id, split.parts[index]));
      const primary = item(line.itemId);
      rows.push({
        itemId: line.itemId,
        itemName: primary.name,
        unit: primary.unit,
        quantity: split.parts[0],
        stock: stock.get(line.itemId) ?? null,
        backupNumber: null,
        primaryName: null,
        lineItemId: line.itemId,
        handChanged: hand !== undefined,
        needed,
        shortfall: split.shortfall,
      });
      line.backups.forEach((id, index) => {
        if (split.parts[index + 1] <= 0) return;
        rows.push({
          itemId: id,
          itemName: item(id).name,
          unit: item(id).unit,
          quantity: split.parts[index + 1],
          stock: stock.get(id) ?? null,
          backupNumber: index + 1,
          primaryName: primary.name,
          lineItemId: line.itemId,
          handChanged: false,
          needed: 0,
          shortfall: 0,
        });
      });
    }
    return [{
      packageId: row.id,
      name: row.name,
      archived: row.archivedAt !== null,
      rows,
      removed: saved.removed.map((id) => ({ itemId: id, itemName: item(id).name })),
    }];
  });
  const extras = value.extras.map((extra) => ({
    itemId: extra.itemId,
    itemName: item(extra.itemId).name,
    unit: item(extra.itemId).unit,
    quantity: extra.quantity,
    stock: stock.get(extra.itemId) ?? null,
  }));
  return { guests, packages: shownPackages, extras };
}

// FLOW-491/493: the card worked out as the event saved it, for the pull list
// and the proposal and BEO.
export async function eventDrinksFor(db: DbLike, event: EventRow) {
  return computeDrinks(db, event, await savedValue(db, event.id));
}

// FLOW-491: the BEO's Drinks section: each package with its items (a backup in
// use names its primary), then event-only items. Null when the card isn't in
// use; shown is false when Drinks is hidden on the event.
export async function beoDrinks(db: DbLike, eventId: string): Promise<BeoContent["drinks"]> {
  const [event] = await db.select().from(events).where(eq(events.id, eventId));
  if (!event) return null;
  const computed = await eventDrinksFor(db, event);
  if (!computed.packages.length && !computed.extras.length) return null;
  const hidden = (await hiddenCardsOf(db, eventId)).includes("drinks");
  return {
    shown: !hidden,
    packages: computed.packages.map((pack) => ({
      name: pack.name,
      items: pack.rows.filter((row) => row.quantity > 0).map((row) => ({
        name: row.itemName, quantity: row.quantity, unit: row.unit, backupFor: row.backupNumber === null ? null : row.primaryName,
      })),
    })),
    others: computed.extras.filter((extra) => extra.quantity > 0)
      .map((extra) => ({ name: extra.itemName, quantity: extra.quantity, unit: extra.unit })),
  };
}

export async function getEventDrinks(db: DbLike, actor: Actor, eventId: string): Promise<EventDrinks> {
  const event = await findVisibleEvent(db, actor, eventId);
  const value = await savedValue(db, eventId);
  const computed = await computeDrinks(db, event as unknown as EventRow, value);
  return { eventId, ...computed, value, canEdit: can(actor, "events.write") };
}

// The card's items as the event's bar requirements: every row's quantity, by
// item (primaries, backups and extras).
export async function syncDrinkRequirements(tx: DbLike, actor: Actor | null, event: EventRow) {
  const value = await savedValue(tx, event.id);
  if (!value.packages.length && !value.extras.length) {
    const [any] = await tx
      .select({ id: eventRequirements.id })
      .from(eventRequirements)
      .where(and(eq(eventRequirements.eventId, event.id), eq(eventRequirements.source, "bar"), isNull(eventRequirements.archivedAt)))
      .limit(1);
    if (!any) return;
  }
  const computed = await computeDrinks(tx, event, value);
  const totals = new Map<string, number>();
  const add = (itemId: string, quantity: number) => {
    if (quantity > 0) totals.set(itemId, round((totals.get(itemId) ?? 0) + quantity));
  };
  for (const each of computed.packages) for (const row of each.rows) add(row.itemId, row.quantity);
  for (const extra of computed.extras) add(extra.itemId, extra.quantity);
  await replaceRequirements(
    tx,
    actor,
    event.id,
    "bar",
    [...totals].map(([itemId, quantity]) => ({ itemId, quantity, basis: "fixed" as const })),
  );
}

export async function setEventDrinks(db: Db, actor: Actor, eventId: string, input: EventDrinksValue): Promise<EventDrinks> {
  if (!can(actor, "events.write")) throw forbidden();
  await db.transaction(async (tx) => {
    const event = await lockVisibleEvent(tx, actor, eventId);
    const before = await savedValue(tx, eventId);
    const had = new Set(before.packages.map((each) => each.packageId));
    const rows = await packageRows(tx, input.packages.map((each) => each.packageId));
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const saved of input.packages) {
      const row = byId.get(saved.packageId);
      // A package already on the event stays when archived; a new one must be live.
      if (!row || (row.archivedAt && !had.has(saved.packageId)))
        throw new ApiError(400, "INVALID_REQUEST", "Choose a current drink package.");
      const inPackage = new Set(row.lines.map((line) => line.itemId));
      if ([...Object.keys(saved.quantities), ...saved.removed].some((id) => !inPackage.has(id)))
        throw new ApiError(400, "INVALID_REQUEST", "Change only the package's own items.");
    }
    const hadExtras = new Set(before.extras.map((extra) => extra.itemId));
    const items = await barItemsById(tx, input.extras.map((extra) => extra.itemId));
    for (const extra of input.extras) {
      const found = items.get(extra.itemId);
      if (!found || (found.archived && !hadExtras.has(extra.itemId)))
        throw new ApiError(400, "INVALID_REQUEST", "Choose items from the current Bar Inventory.");
    }
    await tx
      .insert(eventDrinks)
      .values({ eventId, value: input, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: eventDrinks.eventId, set: { value: input, updatedBy: actor.userId } });
    await syncDrinkRequirements(tx, actor, event as unknown as EventRow);
  });
  return getEventDrinks(db, actor, eventId);
}

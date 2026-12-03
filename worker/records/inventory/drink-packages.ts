import { asc, eq, inArray, isNull } from "drizzle-orm";
import type { z } from "zod";
import type { Actor } from "../../../shared/access";
import type { DrinkPackage, DrinkPackageLines, drinkPackageInputSchema } from "../../../shared/drinks";
import { can } from "../../../shared/policy";
import { writeAudit } from "../../audit/log";
import type { Db, DbLike } from "../../db/client";
import { barInventoryItems, drinkPackages } from "../../db/schema";
import { ApiError, forbidden, notFound } from "../../hono";
import { setArchived } from "../settings/archive";

// Settings › Records › Drink packages (FLOW-484). Anyone who plans events
// (events.write) reads the packages to pick them on an event's Drinks card;
// only the Admin (settings.manage) changes them. Every change is audited.
type PackageRow = typeof drinkPackages.$inferSelect;
type PackageInput = z.output<typeof drinkPackageInputSchema>;
type BarItem = { id: string; name: string; unit: string; archived: boolean };

export const mayReadDrinkPackages = (actor: Actor) => can(actor, "events.write") || can(actor, "settings.manage");

// The Bar Inventory items the packages name, archived ones included (their
// lines show a warning, AC5).
export async function barItemsById(db: DbLike, ids: Iterable<string>): Promise<Map<string, BarItem>> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map();
  const rows = await db
    .select({ id: barInventoryItems.id, name: barInventoryItems.name, unit: barInventoryItems.unit, archivedAt: barInventoryItems.archivedAt })
    .from(barInventoryItems)
    .where(inArray(barInventoryItems.id, wanted));
  return new Map(rows.map((row) => [row.id, { id: row.id, name: row.name, unit: row.unit, archived: row.archivedAt !== null }]));
}

const lineItemIds = (lines: DrinkPackageLines) => lines.flatMap((line) => [line.itemId, ...line.backups]);

function toPackage(row: PackageRow, items: Map<string, BarItem>): DrinkPackage {
  const item = (id: string) => items.get(id) ?? { id, name: "Removed item", unit: "", archived: true };
  const lines = row.lines.map((line) => ({
    itemId: line.itemId,
    itemName: item(line.itemId).name,
    unit: item(line.itemId).unit,
    archived: item(line.itemId).archived,
    backups: line.backups.map((id) => ({ itemId: id, itemName: item(id).name, archived: item(id).archived })),
    amount: line.amount,
  }));
  return {
    id: row.id,
    name: row.name,
    clientDescription: row.clientDescription,
    pricePerGuestCents: row.pricePerGuestCents,
    lines,
    archived: row.archivedAt !== null,
    warnings: lines.filter((line) => line.archived || line.backups.some((backup) => backup.archived)).length,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function toPackages(db: DbLike, rows: PackageRow[]) {
  const items = await barItemsById(db, rows.flatMap((row) => lineItemIds(row.lines)));
  return rows.map((row) => toPackage(row, items));
}

// Every package, live first then archived, by name. Short (tens), so not paged.
export async function listDrinkPackages(db: DbLike, actor: Actor): Promise<DrinkPackage[]> {
  if (!mayReadDrinkPackages(actor)) throw forbidden();
  const rows = await db.select().from(drinkPackages).orderBy(asc(drinkPackages.name), asc(drinkPackages.id));
  const all = await toPackages(db, rows);
  return [...all.filter((each) => !each.archived), ...all.filter((each) => each.archived)];
}

async function findPackage(db: DbLike, id: string): Promise<DrinkPackage> {
  const [row] = await db.select().from(drinkPackages).where(eq(drinkPackages.id, id));
  if (!row) throw notFound("Drink package");
  return (await toPackages(db, [row]))[0];
}

// A new or changed line may only name live Bar Inventory items (AC1). A line
// the package already had keeps an item archived since; it shows a warning.
async function assertItems(db: DbLike, input: PackageInput, before: DrinkPackageLines) {
  const kept = new Set(lineItemIds(before));
  const items = await barItemsById(db, lineItemIds(input.lines));
  for (const id of lineItemIds(input.lines)) {
    const item = items.get(id);
    if (!item || (item.archived && !kept.has(id)))
      throw new ApiError(400, "INVALID_REQUEST", "Choose items from the current Bar Inventory.");
  }
}

const values = (input: PackageInput, actor: Actor) => ({
  name: input.name.trim(),
  clientDescription: input.clientDescription,
  pricePerGuestCents: input.pricePerGuestCents,
  lines: input.lines,
  updatedBy: actor.userId,
});

export async function createDrinkPackage(db: Db, actor: Actor, input: PackageInput): Promise<DrinkPackage> {
  return db.transaction(async (tx) => {
    await assertItems(tx, input, []);
    const [row] = await tx.insert(drinkPackages).values({ ...values(input, actor), createdBy: actor.userId }).returning();
    const after = (await toPackages(tx, [row]))[0];
    await writeAudit(tx, actor, { entityType: "drink_package", entityId: row.id, action: "create", before: null, after });
    return after;
  });
}

export async function updateDrinkPackage(db: Db, actor: Actor, id: string, input: PackageInput): Promise<DrinkPackage> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(drinkPackages).where(eq(drinkPackages.id, id)).for("update");
    if (!current) throw notFound("Drink package");
    await assertItems(tx, input, current.lines);
    const before = (await toPackages(tx, [current]))[0];
    const [row] = await tx.update(drinkPackages).set(values(input, actor)).where(eq(drinkPackages.id, id)).returning();
    const after = (await toPackages(tx, [row]))[0];
    await writeAudit(tx, actor, { entityType: "drink_package", entityId: id, action: "update", before, after });
    return after;
  });
}

// Archived packages aren't offered for new choices; events that picked one keep it.
export async function setDrinkPackageArchived(db: Db, actor: Actor, id: string, archived: boolean): Promise<DrinkPackage> {
  await findPackage(db, id);
  await setArchived(db, actor, id, archived, {
    update: (tx, change) => tx.update(drinkPackages).set(change).where(eq(drinkPackages.id, id)),
    audit: { entityType: "drink_package", snapshot: findPackage },
  });
  return findPackage(db, id);
}

// Live packages by id, for the Drinks card (FLOW-487).
export async function packageRows(db: DbLike, ids: string[]): Promise<PackageRow[]> {
  if (!ids.length) return [];
  return db.select().from(drinkPackages).where(inArray(drinkPackages.id, ids));
}

export const livePackageRows = (db: DbLike) =>
  db.select().from(drinkPackages).where(isNull(drinkPackages.archivedAt));

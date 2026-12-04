import { and, eq } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { associatedItemsInputSchema, type AssociatedItem } from "../../../shared/associated-items";
import { writeAudit } from "../../audit/log";
import type { Db, DbLike } from "../../db/client";
import { associatedItems, barInventoryItems, masterInventoryItems, recipes } from "../../db/schema";
import { ApiError, notFound } from "../../hono";

export type AssociatedSource = "recipe" | "bar";

async function sourceExists(db: DbLike, sourceType: AssociatedSource, sourceId: string) {
  const table = sourceType === "recipe" ? recipes : barInventoryItems;
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.id, sourceId));
  if (!row) throw notFound(sourceType === "recipe" ? "Recipe" : "Bar item");
}

async function masterRows(db: DbLike) {
  return db.select({ item: masterInventoryItems.item, subitem: masterInventoryItems.subitem, archivedAt: masterInventoryItems.archivedAt })
    .from(masterInventoryItems);
}

export async function masterItemLookup(db: DbLike) {
  const rows = (await masterRows(db)).filter((row) => !row.archivedAt);
  const groups = new Map<string, { item: string; subitems: string[]; count: number }>();
  for (const row of rows) {
    const key = row.item.toLocaleLowerCase();
    const group = groups.get(key) ?? { item: row.item, subitems: [], count: 0 };
    group.count++;
    if (row.subitem && !group.subitems.includes(row.subitem)) group.subitems.push(row.subitem);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({ item: group.item, hasSubitems: group.count >= 2, subitems: group.count >= 2 ? group.subitems.sort() : [] }))
    .sort((a, b) => a.item.localeCompare(b.item));
}

export async function getAssociatedItems(db: DbLike, sourceType: AssociatedSource, sourceId: string) {
  await sourceExists(db, sourceType, sourceId);
  const [saved] = await db.select({ items: associatedItems.items }).from(associatedItems)
    .where(and(eq(associatedItems.sourceType, sourceType), eq(associatedItems.sourceId, sourceId)));
  const rows = await masterRows(db);
  return (saved?.items ?? []).map((entry) => ({ ...entry,
    archived: !rows.some((row) => row.item.toLocaleLowerCase() === entry.item.toLocaleLowerCase() && !row.archivedAt && (entry.subitem === null || row.subitem === entry.subitem)),
  }));
}

export async function putAssociatedItems(db: Db, actor: Actor, sourceType: AssociatedSource, sourceId: string, input: AssociatedItem[]) {
  const parsed = associatedItemsInputSchema.parse(input);
  return db.transaction(async (tx) => {
    await sourceExists(tx, sourceType, sourceId);
    const [before] = await tx.select({ items: associatedItems.items }).from(associatedItems)
      .where(and(eq(associatedItems.sourceType, sourceType), eq(associatedItems.sourceId, sourceId))).for("update");
    const lookup = await masterItemLookup(tx);
    for (const entry of parsed) {
      const choice = lookup.find((row) => row.item.toLocaleLowerCase() === entry.item.toLocaleLowerCase());
      const retained = before?.items.some((row) => row.item === entry.item && row.subitem === entry.subitem);
      if (!choice && !retained) throw new ApiError(400, "INVALID_ASSOCIATED_ITEM", `${entry.item} is not a live Master Item.`);
      if (choice && !retained && (choice.hasSubitems ? entry.subitem !== null && !choice.subitems.includes(entry.subitem) : entry.subitem !== null))
        throw new ApiError(400, "INVALID_SUBITEM", `Pick a Subitem for ${entry.item}, or Each event picks.`);
    }
    await tx.insert(associatedItems).values({ sourceType, sourceId, items: parsed, createdBy: actor.userId, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: [associatedItems.sourceType, associatedItems.sourceId], set: { items: parsed, updatedBy: actor.userId } });
    await writeAudit(tx, actor, { entityType: sourceType === "recipe" ? "recipe" : "inventory_item", entityId: sourceId,
      action: "update", before: { associatedItems: before?.items ?? [] }, after: { associatedItems: parsed } });
    return getAssociatedItems(tx, sourceType, sourceId);
  });
}

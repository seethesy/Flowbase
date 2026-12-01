import { eq, sql } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import { NAV_LAYOUT_KEY, type NavLayoutDoc } from "../../../shared/navigation-layout";
import { writeAudit } from "../../audit/log";
import type { Db, DbLike } from "../../db/client";
import { uiLayout } from "../../db/schema";

// The Admin's arrangement of the sidebar headings and tabs (FLOW-405), stored
// with the page layouts under the reserved key app.navigation (no table of its
// own). No row: the code's navigation. Saves and resets are audit-logged.

type StoredValue = typeof uiLayout.$inferInsert.layout;

export async function loadNavLayout(db: DbLike): Promise<NavLayoutDoc | null> {
  const [row] = await db.select({ layout: uiLayout.layout }).from(uiLayout).where(eq(uiLayout.pageKey, NAV_LAYOUT_KEY));
  return row ? (row.layout as unknown as NavLayoutDoc) : null;
}

export async function saveNavLayout(db: Db, actor: Actor, doc: NavLayoutDoc): Promise<NavLayoutDoc> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(uiLayout).where(eq(uiLayout.pageKey, NAV_LAYOUT_KEY));
    const layout = doc as unknown as StoredValue;
    const [row] = await tx
      .insert(uiLayout)
      .values({ pageKey: NAV_LAYOUT_KEY, layout, createdBy: actor.userId, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: uiLayout.pageKey, set: { layout, updatedBy: actor.userId, updatedAt: sql`now()` } })
      .returning();
    await writeAudit(tx, actor, {
      entityType: "ui_layout",
      entityId: row.id,
      action: before ? "update" : "create",
      before: before ? { pageKey: NAV_LAYOUT_KEY, layout: before.layout } : null,
      after: { pageKey: NAV_LAYOUT_KEY, layout: doc },
    });
    return doc;
  });
}

export async function resetNavLayout(db: Db, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(uiLayout).where(eq(uiLayout.pageKey, NAV_LAYOUT_KEY)).returning();
    if (row)
      await writeAudit(tx, actor, {
        entityType: "ui_layout",
        entityId: row.id,
        action: "archive",
        before: { pageKey: NAV_LAYOUT_KEY, layout: row.layout },
        after: { pageKey: NAV_LAYOUT_KEY, layout: null },
      });
  });
}

import { pgTable, text, uuid, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import type { AssociatedItem } from "../../../shared/associated-items";
import { baseColumns, oneOf } from "../conventions";

export const associatedItems = pgTable("associated_items", {
  ...baseColumns(),
  sourceType: text("source_type", { enum: ["recipe", "bar"] }).notNull(),
  sourceId: uuid("source_id").notNull(),
  items: jsonb("items").$type<AssociatedItem[]>().notNull().default([]),
}, (table) => [
  uniqueIndex("associated_items_source_idx").on(table.sourceType, table.sourceId),
  oneOf("associated_items_source_type_check", table.sourceType, ["recipe", "bar"]),
]).enableRLS();

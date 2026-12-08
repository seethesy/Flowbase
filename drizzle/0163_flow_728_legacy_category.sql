-- FLOW-728: the "Legacy category" column and field are gone outside Bar, so an
-- item's old free-text category becomes its Category where the item has none,
-- or only the catch-all its list starts with (Ingredient, Supply, Services: set
-- for every item by FLOW-262 and by imports). A Category of that name is added
-- to the item's classification kind when the list lacks one. Bar items keep
-- their free text as their Bar category and are not touched. Their Type
-- belonged to the old Category, so it is cleared. The text column stays: ratio
-- defaults and proposal rental hints still read it.
CREATE TEMP TABLE "flow_728_items" ON COMMIT DROP AS
SELECT 'master' AS "list", item."id", btrim(item."category") AS "name",
  CASE WHEN item."kind" = 'consumable' THEN COALESCE(item."subtype", 'supply') ELSE item."kind" END AS "kind"
FROM "master_inventory_items" AS item
LEFT JOIN "inventory_categories" AS current ON current."id" = item."category_id"
WHERE btrim(item."category") <> ''
  AND (current."id" IS NULL OR (current."kind", lower(current."name")) IN (('supply', 'supply'), ('service', 'services')))
UNION ALL
SELECT 'kitchen', item."id", btrim(item."category"), 'ingredient'
FROM "kitchen_ingredients" AS item
LEFT JOIN "inventory_categories" AS current ON current."id" = item."category_id"
WHERE btrim(item."category") <> ''
  AND (current."id" IS NULL OR (current."kind" = 'ingredient' AND lower(current."name") = 'ingredient'));
--> statement-breakpoint
INSERT INTO "inventory_categories" ("kind", "name", "sort_order")
SELECT missing."kind", missing."name",
  COALESCE((SELECT max(existing."sort_order") FROM "inventory_categories" AS existing WHERE existing."kind" = missing."kind"), -1)
    + row_number() OVER (PARTITION BY missing."kind" ORDER BY lower(missing."name"))
FROM (
  SELECT DISTINCT ON (item."kind", lower(item."name")) item."kind", item."name"
  FROM "flow_728_items" AS item
  WHERE NOT EXISTS (
    SELECT 1 FROM "inventory_categories" AS category
    WHERE category."kind" = item."kind" AND lower(category."name") = lower(item."name") AND category."archived_at" IS NULL
  )
  ORDER BY item."kind", lower(item."name"), item."name"
) AS missing;
--> statement-breakpoint
UPDATE "master_inventory_items" AS target SET "category_id" = category."id", "type_id" = NULL, "updated_at" = now()
FROM "flow_728_items" AS item, "inventory_categories" AS category
WHERE item."list" = 'master' AND target."id" = item."id"
  AND category."kind" = item."kind" AND lower(category."name") = lower(item."name") AND category."archived_at" IS NULL;
--> statement-breakpoint
UPDATE "kitchen_ingredients" AS target SET "category_id" = category."id", "type_id" = NULL, "updated_at" = now()
FROM "flow_728_items" AS item, "inventory_categories" AS category
WHERE item."list" = 'kitchen' AND target."id" = item."id"
  AND category."kind" = item."kind" AND lower(category."name") = lower(item."name") AND category."archived_at" IS NULL;

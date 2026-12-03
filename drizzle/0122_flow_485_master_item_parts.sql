DROP VIEW "public"."all_inventory_items";--> statement-breakpoint
ALTER TABLE "master_inventory_items" ADD COLUMN "item" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "master_inventory_items" ADD COLUMN "subitem" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bar_inventory_items" ADD COLUMN "item" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bar_inventory_items" ADD COLUMN "subitem" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "kitchen_ingredients" ADD COLUMN "item" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "kitchen_ingredients" ADD COLUMN "subitem" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "master_inventory_items" SET
  "item" = CASE WHEN strpos("name", ' – ') > 0 THEN split_part("name", ' – ', 1) ELSE "name" END,
  "subitem" = CASE WHEN strpos("name", ' – ') > 0 THEN substring("name" from strpos("name", ' – ') + 3) ELSE '' END;--> statement-breakpoint
UPDATE "bar_inventory_items" SET "item" = "name";--> statement-breakpoint
UPDATE "kitchen_ingredients" SET "item" = "name";--> statement-breakpoint
CREATE VIEW "public"."all_inventory_items" WITH (security_invoker = true) AS (select * from "master_inventory_items" union all select * from "bar_inventory_items" union all select * from "kitchen_ingredients");

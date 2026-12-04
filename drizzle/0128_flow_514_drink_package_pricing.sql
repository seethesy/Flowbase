ALTER TABLE "drink_packages" ADD COLUMN "type" text DEFAULT 'non_alcoholic' NOT NULL;--> statement-breakpoint
ALTER TABLE "drink_packages" ADD COLUMN "pricing" jsonb DEFAULT '{"mode":"per_guest","priceCents":null}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "drink_packages" ADD COLUMN "menu_items" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- FLOW-514 AC7: existing packages keep their per-guest price, and are alcoholic
-- when any line is a Bar Inventory item in an alcohol category.
UPDATE "drink_packages" SET "pricing" = jsonb_build_object('mode', 'per_guest', 'priceCents', "price_per_guest_cents");--> statement-breakpoint
UPDATE "drink_packages" p SET "type" = 'alcoholic'
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements(p."lines") AS line
  JOIN "bar_inventory_items" i ON i."id" = (line->>'itemId')::uuid
  WHERE i."category" IN ('Beer', 'Wine', 'Champagne', 'Liquor', 'Cordials')
);

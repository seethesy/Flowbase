CREATE TABLE "event_inventory_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"unit_price_cents" integer,
	"note" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"generated_quantity" numeric(14, 4),
	"associated_from" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "event_inventory_links_source_check" CHECK ("event_inventory_links"."source" in ('manual', 'associated', 'import')),
	CONSTRAINT "event_inventory_links_quantity_positive" CHECK ("event_inventory_links"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "event_inventory_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_inventory_links" ADD CONSTRAINT "event_inventory_links_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_inventory_links" ADD CONSTRAINT "event_inventory_links_item_id_master_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."master_inventory_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_inventory_links_item_idx" ON "event_inventory_links" USING btree ("event_id","item_id") WHERE "event_inventory_links"."archived_at" is null;

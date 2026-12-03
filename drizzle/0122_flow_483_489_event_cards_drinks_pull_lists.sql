CREATE TABLE "event_card_choices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"card_id" text NOT NULL,
	"shown" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_card_choices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "event_drinks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"value" jsonb DEFAULT '{"packages":[],"extras":[]}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_drinks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pull_list_pullers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"pull_list_id" uuid NOT NULL,
	"list" text NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "pull_list_pullers_list_check" CHECK ("pull_list_pullers"."list" in ('rental', 'bar', 'misc'))
);
--> statement-breakpoint
ALTER TABLE "pull_list_pullers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "drink_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL,
	"client_description" text DEFAULT '' NOT NULL,
	"price_per_guest_cents" integer,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "drink_packages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pull_lists" DROP CONSTRAINT "pull_lists_puller_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "pull_list_lines" ADD COLUMN "bar_item_id" uuid;--> statement-breakpoint
ALTER TABLE "event_card_choices" ADD CONSTRAINT "event_card_choices_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_drinks" ADD CONSTRAINT "event_drinks_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_list_pullers" ADD CONSTRAINT "pull_list_pullers_pull_list_id_pull_lists_id_fk" FOREIGN KEY ("pull_list_id") REFERENCES "public"."pull_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_list_pullers" ADD CONSTRAINT "pull_list_pullers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_card_choices_card_idx" ON "event_card_choices" USING btree ("event_id","card_id");--> statement-breakpoint
CREATE UNIQUE INDEX "event_drinks_event_idx" ON "event_drinks" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pull_list_pullers_line_idx" ON "pull_list_pullers" USING btree ("pull_list_id","list","user_id");--> statement-breakpoint
ALTER TABLE "pull_list_lines" ADD CONSTRAINT "pull_list_lines_bar_item_id_bar_inventory_items_id_fk" FOREIGN KEY ("bar_item_id") REFERENCES "public"."bar_inventory_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- FLOW-489: the single puller becomes the Rental list's puller.
INSERT INTO "pull_list_pullers" ("pull_list_id", "list", "user_id", "created_by")
SELECT "id", 'rental', "puller_id", "updated_by" FROM "pull_lists" WHERE "puller_id" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- FLOW-489: Kitchen equipment and custom groups go to Rental; Decor and Supplies to Misc.
UPDATE "pull_list_lines" SET "line_group" = CASE WHEN "line_group" IN ('decor', 'supplies') THEN 'misc' ELSE 'rental' END;--> statement-breakpoint
-- FLOW-487: an event's bar plan item lines become items just for that event on
-- its Drinks card (whole units, per guest worked out for its guests); its tier
-- lines are dropped.
INSERT INTO "event_drinks" ("event_id", "value")
SELECT r."event_id", jsonb_build_object(
  'packages', '[]'::jsonb,
  'extras', jsonb_agg(jsonb_build_object(
    'itemId', r."item_id",
    'quantity', CASE WHEN r."basis" = 'per_guest'
      THEN ceil(r."quantity" * coalesce(e."servings_count", e."guest_count", 0))
      ELSE r."quantity" END
  ) ORDER BY r."created_at")
)
FROM "event_requirements" r
JOIN "events" e ON e."id" = r."event_id"
WHERE r."source" = 'bar' AND r."archived_at" IS NULL
GROUP BY r."event_id"
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "event_requirements" r SET "basis" = 'fixed', "quantity" = ceil(r."quantity" * coalesce(e."servings_count", e."guest_count", 0))
FROM "events" e
WHERE e."id" = r."event_id" AND r."source" = 'bar' AND r."basis" = 'per_guest' AND r."archived_at" IS NULL;--> statement-breakpoint
UPDATE "event_bar_tiers" SET "archived_at" = now() WHERE "archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "pull_lists" DROP COLUMN "puller_id";--> statement-breakpoint
ALTER TABLE "pull_lists" DROP COLUMN "group_layout";--> statement-breakpoint
ALTER TABLE "pull_list_lines" ADD CONSTRAINT "pull_list_lines_list_check" CHECK ("pull_list_lines"."line_group" in ('rental', 'bar', 'misc'));--> statement-breakpoint
ALTER TABLE "pull_list_lines" ADD CONSTRAINT "pull_list_lines_one_item_check" CHECK ("pull_list_lines"."item_id" is null or "pull_list_lines"."bar_item_id" is null);
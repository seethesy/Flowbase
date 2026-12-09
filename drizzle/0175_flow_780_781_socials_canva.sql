CREATE TABLE "canva_designs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"tab" text DEFAULT 'overview' NOT NULL,
	"event_id" uuid,
	"preview" text,
	CONSTRAINT "canva_designs_tab_check" CHECK ("canva_designs"."tab" in ('overview', 'socials', 'influencers', 'content', 'partners', 'events', 'orders', 'seo', 'website', 'analytics'))
);
--> statement-breakpoint
ALTER TABLE "canva_designs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_key_check";--> statement-breakpoint
ALTER TABLE "canva_designs" ADD CONSTRAINT "canva_designs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "canva_designs_tab_idx" ON "canva_designs" USING btree ("tab") WHERE "canva_designs"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "canva_designs_event_idx" ON "canva_designs" USING btree ("event_id") WHERE "canva_designs"."archived_at" is null;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_key_check" CHECK ("settings"."key" in ('company', 'defaults', 'socials'));
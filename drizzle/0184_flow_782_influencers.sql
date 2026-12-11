CREATE TABLE "event_influencers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"influencer_id" uuid NOT NULL,
	"roles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_influencers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "influencer_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"influencer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	CONSTRAINT "influencer_activity_kind_check" CHECK ("influencer_activity"."kind" in ('email', 'event', 'note'))
);
--> statement-breakpoint
ALTER TABLE "influencer_activity" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "influencer_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"influencer_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"handle" text NOT NULL,
	"link" text DEFAULT '' NOT NULL,
	"followers" integer,
	"followers_read_on" date,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "influencer_channels_platform_check" CHECK ("influencer_channels"."platform" in ('instagram', 'tiktok', 'facebook', 'youtube', 'linkedin', 'x', 'other'))
);
--> statement-breakpoint
ALTER TABLE "influencer_channels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "influencer_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_influencer_id" uuid NOT NULL,
	"url" text DEFAULT '' NOT NULL,
	"platform" text DEFAULT 'instagram' NOT NULL,
	"posted_on" date,
	"views" integer,
	"likes" integer,
	"comments" integer,
	"link_clicks" integer,
	CONSTRAINT "influencer_posts_platform_check" CHECK ("influencer_posts"."platform" in ('instagram', 'tiktok', 'facebook', 'youtube', 'linkedin', 'x', 'other'))
);
--> statement-breakpoint
ALTER TABLE "influencer_posts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "influencers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL,
	"niche" text DEFAULT '' NOT NULL,
	"area" text DEFAULT '' NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"photo_url" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"favorite" boolean DEFAULT false NOT NULL,
	"worked_with_us" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "influencers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "social_handle" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_influencers" ADD CONSTRAINT "event_influencers_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_influencers" ADD CONSTRAINT "event_influencers_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_activity" ADD CONSTRAINT "influencer_activity_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_channels" ADD CONSTRAINT "influencer_channels_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_posts" ADD CONSTRAINT "influencer_posts_event_influencer_id_event_influencers_id_fk" FOREIGN KEY ("event_influencer_id") REFERENCES "public"."event_influencers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_influencers_pair_idx" ON "event_influencers" USING btree ("event_id","influencer_id") WHERE "event_influencers"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "event_influencers_influencer_idx" ON "event_influencers" USING btree ("influencer_id");--> statement-breakpoint
CREATE INDEX "influencer_activity_influencer_idx" ON "influencer_activity" USING btree ("influencer_id","created_at");--> statement-breakpoint
CREATE INDEX "influencer_channels_influencer_idx" ON "influencer_channels" USING btree ("influencer_id");--> statement-breakpoint
CREATE INDEX "influencer_channels_handle_idx" ON "influencer_channels" USING btree (lower("handle")) WHERE "influencer_channels"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "influencer_posts_link_idx" ON "influencer_posts" USING btree ("event_influencer_id");--> statement-breakpoint
CREATE INDEX "influencers_name_trgm_idx" ON "influencers" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "influencers_favorite_idx" ON "influencers" USING btree ("favorite") WHERE "influencers"."archived_at" is null;
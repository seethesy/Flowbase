CREATE TABLE "beo_edit_locks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"beo_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "beo_edit_locks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_timeline_entries" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "beo_edit_locks_beo_idx" ON "beo_edit_locks" USING btree ("beo_id");
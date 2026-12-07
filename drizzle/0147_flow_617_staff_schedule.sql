CREATE TABLE "staff_time_off" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"approval_id" uuid,
	CONSTRAINT "staff_time_off_kind_check" CHECK ("staff_time_off"."kind" in ('unavailable', 'request')),
	CONSTRAINT "staff_time_off_status_check" CHECK ("staff_time_off"."status" in ('pending', 'approved', 'declined', 'withdrawn')),
	CONSTRAINT "staff_time_off_range_check" CHECK ("staff_time_off"."to_date" >= "staff_time_off"."from_date")
);
--> statement-breakpoint
ALTER TABLE "staff_time_off" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD COLUMN "person_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD COLUMN "time_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD COLUMN "published_assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD COLUMN "published_detail" jsonb;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "internal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "staffing_phases" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "staffing_notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_time_off" ADD CONSTRAINT "staff_time_off_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_time_off_user_idx" ON "staff_time_off" USING btree ("user_id","from_date");--> statement-breakpoint
ALTER TABLE "event_staff_slots" ADD CONSTRAINT "event_staff_slots_published_assignee_id_users_id_fk" FOREIGN KEY ("published_assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_staff_slots_published_idx" ON "event_staff_slots" USING btree ("published_assignee_id");
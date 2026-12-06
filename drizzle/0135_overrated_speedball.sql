CREATE TABLE "readiness_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"question" text NOT NULL,
	"due_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "readiness_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "readiness_questions_event_idx" ON "readiness_questions" USING btree ("event_id");
--> statement-breakpoint
-- FLOW-601: replace existing Event page arrangements once; later Admin saves remain.
DELETE FROM "ui_layout" WHERE "page_key" = 'events.detail';

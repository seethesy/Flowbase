CREATE TABLE "lead_warning_dismissals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"event_id" uuid NOT NULL,
	"warning" text NOT NULL,
	"cause" text NOT NULL,
	CONSTRAINT "lead_warning_dismissals_warning_check" CHECK ("lead_warning_dismissals"."warning" in ('needs_review', 'possible_duplicate'))
);
--> statement-breakpoint
ALTER TABLE "lead_warning_dismissals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "lead_warning_dismissals_live_idx" ON "lead_warning_dismissals" USING btree ("event_id","warning","cause") WHERE "lead_warning_dismissals"."archived_at" is null;
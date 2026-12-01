CREATE TABLE "field_availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"record_type" text NOT NULL,
	"unavailable" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "field_availability_record_type_unique" UNIQUE("record_type"),
	CONSTRAINT "field_availability_record_type_check" CHECK ("field_availability"."record_type" in ('event', 'client'))
);
--> statement-breakpoint
ALTER TABLE "field_availability" ENABLE ROW LEVEL SECURITY;
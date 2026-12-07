ALTER TABLE "events" ADD COLUMN "event_notes" jsonb;--> statement-breakpoint
ALTER TABLE "beos" ADD COLUMN "transportation_notes" text DEFAULT '' NOT NULL;
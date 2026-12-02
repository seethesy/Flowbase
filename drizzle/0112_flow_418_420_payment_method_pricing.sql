ALTER TABLE "proposal_versions" ADD COLUMN "pricing" jsonb;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "payment_method" text;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_payment_method_check" CHECK ("events"."payment_method" in ('card', 'zelle', 'ach', 'wire', 'check', 'cash'));
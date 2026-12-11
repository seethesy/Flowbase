ALTER TABLE "attachments" ADD COLUMN "content_status" text DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "content_status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "content_status_by" uuid;--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "media_seconds" integer;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_content_status_check" CHECK ("attachments"."content_status" in ('new', 'ready_to_post', 'posted'));
ALTER TABLE "proposal_versions" ALTER COLUMN "docx" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "proposals" ADD COLUMN "active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_active_event_idx" ON "proposals" USING btree ("event_id") WHERE "proposals"."active" and "proposals"."archived_at" is null;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_has_file" CHECK ("proposal_versions"."docx" is not null or "proposal_versions"."pdf" is not null);
CREATE TABLE "email_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"name" text NOT NULL,
	"audience" text NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"body" jsonb NOT NULL,
	"owner_id" uuid,
	"shared" boolean DEFAULT true NOT NULL,
	"seed_key" text,
	CONSTRAINT "email_templates_audience_check" CHECK ("email_templates"."audience" in ('clients', 'influencers'))
);
--> statement-breakpoint
ALTER TABLE "email_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "email_templates_audience_idx" ON "email_templates" USING btree ("audience");--> statement-breakpoint
CREATE UNIQUE INDEX "email_templates_seed_key_idx" ON "email_templates" USING btree ("seed_key");
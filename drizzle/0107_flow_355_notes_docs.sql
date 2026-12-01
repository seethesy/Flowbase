CREATE TABLE "notes_docs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"title" text NOT NULL,
	"content" jsonb NOT NULL,
	"edit_roles" jsonb,
	"pinned" boolean DEFAULT false NOT NULL,
	"source" text,
	CONSTRAINT "notes_docs_source_unique" UNIQUE("source")
);
--> statement-breakpoint
ALTER TABLE "notes_docs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "notes_docs_one_pinned_idx" ON "notes_docs" USING btree ("pinned") WHERE "notes_docs"."pinned" and "notes_docs"."archived_at" is null;
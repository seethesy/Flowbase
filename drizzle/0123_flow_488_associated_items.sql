CREATE TABLE "associated_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "archived_at" timestamp with time zone,
  "source_type" text NOT NULL,
  "source_id" uuid NOT NULL,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  CONSTRAINT "associated_items_source_type_check" CHECK ("source_type" IN ('recipe', 'bar'))
);--> statement-breakpoint
CREATE UNIQUE INDEX "associated_items_source_idx" ON "associated_items" ("source_type", "source_id");--> statement-breakpoint
ALTER TABLE "associated_items" ENABLE ROW LEVEL SECURITY;

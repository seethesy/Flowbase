CREATE TABLE "kitchen_menu_line_assignees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"line_id" uuid NOT NULL,
	"user_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kitchen_menu_line_assignees" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "kitchen_menu_lines" ADD COLUMN "progress" text DEFAULT 'not_started' NOT NULL;--> statement-breakpoint
ALTER TABLE "kitchen_menu_line_assignees" ADD CONSTRAINT "kitchen_menu_line_assignees_line_id_kitchen_menu_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."kitchen_menu_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_menu_line_assignees_line_user_idx" ON "kitchen_menu_line_assignees" USING btree ("line_id","user_id");--> statement-breakpoint
CREATE INDEX "kitchen_menu_line_assignees_user_idx" ON "kitchen_menu_line_assignees" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "kitchen_menu_lines" ADD CONSTRAINT "kitchen_menu_lines_progress_check" CHECK ("kitchen_menu_lines"."progress" in ('not_started', 'in_progress', 'done'));
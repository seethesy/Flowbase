ALTER TABLE "pull_list_lines" ADD COLUMN "unload" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "beos" ADD COLUMN "components" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "beos" ADD COLUMN "setup_start" text;--> statement-breakpoint
ALTER TABLE "beos" ADD COLUMN "setup_end" text;--> statement-breakpoint
ALTER TABLE "beos" ADD COLUMN "breakdown_start" text;--> statement-breakpoint
ALTER TABLE "beos" ADD COLUMN "breakdown_end" text;
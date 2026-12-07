ALTER TABLE "events" ADD COLUMN "guest_restrictions" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "kitchen_menu_lines" ADD COLUMN "display" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "kitchen_menu_lines" ADD CONSTRAINT "kitchen_menu_lines_display_check" CHECK ("kitchen_menu_lines"."display" in ('', 'passed', 'plated', 'buffet', 'stationed'));
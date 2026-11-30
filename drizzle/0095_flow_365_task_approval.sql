ALTER TABLE "task_template_items" DROP CONSTRAINT "task_template_items_type_check";--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_type_check";--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_status_check";--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "type" SET DEFAULT 'none';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "needs_approval" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "task_template_items" ADD CONSTRAINT "task_template_items_type_check" CHECK ("task_template_items"."type" in ('none', 'sales', 'core_team', 'kitchen', 'prep', 'production', 'misc'));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_type_check" CHECK ("tasks"."type" in ('none', 'sales', 'core_team', 'kitchen', 'prep', 'production', 'misc'));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_status_check" CHECK ("tasks"."status" in ('todo', 'in_progress', 'blocked', 'awaiting_approval', 'done'));
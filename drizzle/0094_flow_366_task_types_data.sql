-- FLOW-366: task types are none, sales, core_team, kitchen, prep, production
-- and misc. General, Delegated and Truck loading tasks and template items
-- become none; saved views filtering on a retired type drop that filter. The
-- generated migration after this one replaces the checks again with the same list.
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_type_check";--> statement-breakpoint
UPDATE "tasks" SET "type" = 'none' WHERE "type" IN ('general', 'delegated', 'truck_load');--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_type_check" CHECK ("tasks"."type" in ('none', 'sales', 'core_team', 'kitchen', 'prep', 'production', 'misc'));--> statement-breakpoint
ALTER TABLE "task_template_items" DROP CONSTRAINT "task_template_items_type_check";--> statement-breakpoint
UPDATE "task_template_items" SET "type" = 'none' WHERE "type" IN ('general', 'delegated', 'truck_load');--> statement-breakpoint
ALTER TABLE "task_template_items" ADD CONSTRAINT "task_template_items_type_check" CHECK ("task_template_items"."type" in ('none', 'sales', 'core_team', 'kitchen', 'prep', 'production', 'misc'));--> statement-breakpoint
UPDATE "task_views" SET "filter" = "filter" - 'type' WHERE "filter"->>'type' IN ('general', 'delegated', 'truck_load');

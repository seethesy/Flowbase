ALTER TABLE "tasks" ADD COLUMN "status_changed_at" timestamp with time zone;--> statement-breakpoint
-- FLOW-609: earlier tasks keep no status history, so a done task counts from
-- when it was completed, a to-do task from when it was made, and any other
-- status from its last change.
UPDATE "tasks" SET "status_changed_at" = CASE
  WHEN "status" = 'done' AND "completed_at" IS NOT NULL THEN "completed_at"
  WHEN "status" = 'todo' THEN "created_at"
  ELSE "updated_at" END;

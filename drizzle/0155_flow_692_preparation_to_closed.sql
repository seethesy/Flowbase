-- FLOW-692: the Preparation status is removed. Every event at Preparation
-- becomes Closed, and status history rows naming Preparation are rewritten to
-- Closed so the next migration can rebuild the status checks without it.
UPDATE "events" SET "status" = 'closed' WHERE "status" = 'preparation';--> statement-breakpoint
UPDATE "event_status_history" SET "to_status" = 'closed' WHERE "to_status" = 'preparation';--> statement-breakpoint
UPDATE "event_status_history" SET "from_status" = 'closed' WHERE "from_status" = 'preparation';--> statement-breakpoint
-- A calendar default view that filtered on the Prep group filters on
-- Confirmed (Closed) instead; Confirmed is listed once.
UPDATE "calendar_views" SET "filter" = jsonb_set("filter", '{status}', (
    SELECT COALESCE(jsonb_agg(DISTINCT CASE WHEN "value" = 'preparation' THEN 'confirmed' ELSE "value" END), '[]'::jsonb)
    FROM jsonb_array_elements_text("filter" -> 'status') AS "value"))
WHERE jsonb_typeof("filter" -> 'status') = 'array' AND "filter" -> 'status' ? 'preparation';

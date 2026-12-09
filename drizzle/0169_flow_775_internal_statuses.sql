-- FLOW-775: an internal event is Scheduled, Done or Canceled (stored as
-- closed, finished and lost). An internal event left at any other status moves
-- to Scheduled, with a status history row that says why. Its client and sales
-- records are left as they are; turning Internal on from now on archives them.
INSERT INTO "event_status_history" ("event_id", "from_status", "to_status", "reason", "manual")
SELECT "id", "status", 'closed', 'Made an internal event.', false
FROM "events"
WHERE "internal" AND "status" NOT IN ('closed', 'finished', 'lost');--> statement-breakpoint
UPDATE "events" SET "status" = 'closed', "updated_at" = now()
WHERE "internal" AND "status" NOT IN ('closed', 'finished', 'lost');

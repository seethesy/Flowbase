-- FLOW-665: Publish is gone and an assignment is live once saved. Everyone on a
-- role now counts as told about it, so the first notice sweep after this
-- release sends nothing for assignments made before it; later changes are
-- grouped per person and sent after 10 quiet minutes.
UPDATE "event_staff_slots" AS slot SET
  "notified_assignee_id" = slot."assignee_id",
  "notified_detail" = jsonb_build_object(
    'date', to_char(shift."starts_at" AT TIME ZONE 'America/New_York', 'YYYY-MM-DD'),
    'position', slot."position",
    'time', CASE WHEN slot."time_text" <> '' THEN slot."time_text" ELSE
      regexp_replace(to_char(shift."starts_at" AT TIME ZONE 'America/New_York', 'FMHH12:MIAM'), ':00(AM|PM)$', '\1')
      || '–' ||
      regexp_replace(to_char(shift."ends_at" AT TIME ZONE 'America/New_York', 'FMHH12:MIAM'), ':00(AM|PM)$', '\1') END,
    'eventTitle', event."title")
FROM "event_shifts" AS shift, "events" AS event
WHERE shift."id" = slot."shift_id" AND event."id" = shift."event_id"
  AND slot."assignee_id" IS NOT NULL AND slot."archived_at" IS NULL
  AND shift."archived_at" IS NULL AND event."archived_at" IS NULL AND event."status" <> 'lost';

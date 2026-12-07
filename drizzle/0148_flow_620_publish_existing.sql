-- FLOW-620: assignments are drafts until Publish. Assignments made before it
-- were already notified one by one, so they start out published: My shifts
-- keeps showing them and the first Publish doesn't repeat them.
UPDATE "event_staff_slots" AS slot SET
  "published_assignee_id" = slot."assignee_id",
  "published_detail" = jsonb_build_object(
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
  AND shift."archived_at" IS NULL AND event."archived_at" IS NULL;

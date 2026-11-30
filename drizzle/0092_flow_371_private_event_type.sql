-- FLOW-371: "Private" joins the event types (defaultListValues in
-- shared/settings.ts). Skipped when the Admin already has it.
INSERT INTO "list_values" ("list_key", "label", "sort_order")
SELECT 'event_type', 'Private', COALESCE(MAX("sort_order") + 1, 0)
FROM "list_values"
WHERE "list_key" = 'event_type'
  AND NOT EXISTS (
    SELECT 1 FROM "list_values"
    WHERE "list_key" = 'event_type' AND lower("label") = 'private' AND "archived_at" IS NULL
  );

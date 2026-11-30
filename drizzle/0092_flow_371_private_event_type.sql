-- FLOW-371: "Private" joins the event types (defaultListValues in
-- shared/settings.ts). Skipped when the Admin already has it.
INSERT INTO "list_values" ("list_key", "label", "sort_order")
SELECT v."list_key", v."label", v."sort_order"
FROM (VALUES ('event_type', 'Private', 2)) AS v("list_key", "label", "sort_order")
WHERE NOT EXISTS (
  SELECT 1 FROM "list_values"
  WHERE "list_key" = 'event_type' AND lower("label") = 'private' AND "archived_at" IS NULL
);

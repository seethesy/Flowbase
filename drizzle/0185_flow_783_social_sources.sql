-- FLOW-783: the social lead sources join the Lead sources list (defaultListValues
-- in shared/settings.ts), after Other. One the Admin already has is skipped
-- (labels are unique per list, case ignored).
INSERT INTO "list_values" ("list_key", "label", "sort_order")
SELECT v."list_key", v."label", v."sort_order"
FROM (VALUES ('lead_source', 'Instagram', 11), ('lead_source', 'Facebook', 12), ('lead_source', 'TikTok', 13), ('lead_source', 'LinkedIn', 14)) AS v("list_key", "label", "sort_order")
WHERE NOT EXISTS (
  SELECT 1 FROM "list_values"
  WHERE "list_key" = 'lead_source' AND lower("label") = lower(v."label") AND "archived_at" IS NULL
);

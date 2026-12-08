-- FLOW-745/746/748: Settings › Company and Settings › Staff split into
-- sub-tabs, each its own page layout, and Settings › Connections gained an
-- SMS outbox sub-tab. A saved layout is copied to each new sub-tab with only
-- the built-in cards and field boxes that sub-tab holds, so a card keeps its
-- saved size, style and fields on its new sub-tab. Custom cards and text stay
-- on the page they were on (Company, People, Collector health).
INSERT INTO "ui_layout" ("page_key", "layout", "created_by", "updated_by")
SELECT tab.page_key, filtered.layout, source.created_by, source.updated_by
FROM (VALUES
  ('settings.company', 'settings.notifications', ARRAY['email-settings'], ARRAY[]::text[]),
  ('settings.company', 'settings.defaults', ARRAY['defaults'], ARRAY['defaults']),
  ('settings.company', 'settings.sms', ARRAY['sms-settings'], ARRAY['sms-settings']),
  ('settings.staff', 'settings.roles', ARRAY['roles', 'areas', 'cards'], ARRAY[]::text[]),
  ('settings.staff', 'settings.staff-navigation', ARRAY['navigation'], ARRAY[]::text[]),
  ('settings.collector', 'settings.sms-outbox', ARRAY['sms'], ARRAY[]::text[])
) AS tab(from_key, page_key, blocks, field_cards)
JOIN "ui_layout" AS source ON source.page_key = tab.from_key
CROSS JOIN LATERAL (
  SELECT (source.layout - 'tables' - 'tableFilters')
    || jsonb_build_object('blocks', COALESCE((
      SELECT jsonb_agg(entry.block ORDER BY entry.position)
      FROM jsonb_array_elements(source.layout -> 'blocks') WITH ORDINALITY AS entry(block, position)
      WHERE entry.block ->> 'kind' = 'builtin' AND entry.block ->> 'id' = ANY(tab.blocks)
    ), '[]'::jsonb))
    || CASE WHEN source.layout ? 'fieldBoxes' THEN jsonb_build_object('fieldBoxes', COALESCE((
      SELECT jsonb_object_agg(box.key, box.value) FROM jsonb_each(source.layout -> 'fieldBoxes') AS box
      WHERE box.key = ANY(tab.field_cards)
    ), '{}'::jsonb)) ELSE '{}'::jsonb END AS layout
) AS filtered
ON CONFLICT ("page_key") DO NOTHING;
--> statement-breakpoint
-- The moved cards and field boxes leave the page they came from.
UPDATE "ui_layout" AS source
SET "layout" = source.layout
    || jsonb_build_object('blocks', COALESCE((
      SELECT jsonb_agg(entry.block ORDER BY entry.position)
      FROM jsonb_array_elements(source.layout -> 'blocks') WITH ORDINALITY AS entry(block, position)
      WHERE NOT (entry.block ->> 'kind' = 'builtin' AND entry.block ->> 'id' = ANY(moved.blocks))
    ), '[]'::jsonb))
    || CASE WHEN source.layout ? 'fieldBoxes' THEN jsonb_build_object('fieldBoxes',
      (source.layout -> 'fieldBoxes') - moved.field_cards) ELSE '{}'::jsonb END,
  "updated_at" = now()
FROM (VALUES
  ('settings.company', ARRAY['email-settings', 'defaults', 'sms-settings'], ARRAY['defaults', 'sms-settings']),
  ('settings.staff', ARRAY['roles', 'areas', 'cards', 'navigation'], ARRAY[]::text[]),
  ('settings.collector', ARRAY['sms'], ARRAY[]::text[])
) AS moved(page_key, blocks, field_cards)
WHERE source.page_key = moved.page_key AND source.layout ? 'blocks';

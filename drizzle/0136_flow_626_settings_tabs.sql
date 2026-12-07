-- FLOW-626: Settings › Records is split into the Lists, Events, Inventory and
-- Imports tabs, each its own page layout. A saved Records layout is copied to
-- each tab with only that tab's built-in cards, field cards and tables, so a
-- card keeps its saved position and size on its new tab. Custom cards and text
-- go to Lists. The tab lists match shared/settings-tabs.ts
-- (tests/settings/settings-tabs.test.ts checks both).
INSERT INTO "ui_layout" ("page_key", "layout", "created_by", "updated_by")
SELECT tab.page_key, filtered.layout, records.created_by, records.updated_by
FROM "ui_layout" AS records
CROSS JOIN (VALUES
  ('settings.lists', ARRAY['lists'], ARRAY[]::text[], ARRAY[]::text[], true),
  ('settings.events', ARRAY['fields', 'event-cards'], ARRAY[]::text[], ARRAY[]::text[], false),
  ('settings.inventory', ARRAY['categories', 'locations', 'ratio-defaults', 'pull-list-buffer', 'drink-packages'], ARRAY['ratio-defaults', 'pull-list-buffer'], ARRAY['settings.categories', 'settings.locations'], false),
  ('settings.imports', ARRAY['imports'], ARRAY[]::text[], ARRAY['settings.import-log'], false)
) AS tab(page_key, blocks, field_cards, tables, custom)
CROSS JOIN LATERAL (
  SELECT records.layout
    || jsonb_build_object('blocks', COALESCE((
      SELECT jsonb_agg(entry.block ORDER BY entry.position)
      FROM jsonb_array_elements(records.layout -> 'blocks') WITH ORDINALITY AS entry(block, position)
      WHERE CASE WHEN entry.block ->> 'kind' = 'builtin' THEN entry.block ->> 'id' = ANY(tab.blocks) ELSE tab.custom END
    ), '[]'::jsonb))
    || CASE WHEN records.layout ? 'fieldBoxes' THEN jsonb_build_object('fieldBoxes', COALESCE((
      SELECT jsonb_object_agg(box.key, box.value) FROM jsonb_each(records.layout -> 'fieldBoxes') AS box
      WHERE box.key = ANY(tab.field_cards)
    ), '{}'::jsonb)) ELSE '{}'::jsonb END
    || CASE WHEN records.layout ? 'tables' THEN jsonb_build_object('tables', COALESCE((
      SELECT jsonb_object_agg(config.key, config.value) FROM jsonb_each(records.layout -> 'tables') AS config
      WHERE config.key = ANY(tab.tables)
    ), '{}'::jsonb)) ELSE '{}'::jsonb END
    || CASE WHEN records.layout ? 'tableFilters' THEN jsonb_build_object('tableFilters', COALESCE((
      SELECT jsonb_object_agg(bar.key, bar.value) FROM jsonb_each(records.layout -> 'tableFilters') AS bar
      WHERE bar.key = ANY(tab.tables)
    ), '{}'::jsonb)) ELSE '{}'::jsonb END AS layout
) AS filtered
WHERE records.page_key = 'settings.records'
ON CONFLICT ("page_key") DO NOTHING;
--> statement-breakpoint
-- A Note on Records (FLOW-355) keeps its notes doc: the doc follows the Note
-- to the tab whose layout now holds it.
UPDATE "notes_docs" AS note
SET "source" = moved.page_key || ':' || substr(note.source, length('settings.records:') + 1), "updated_at" = now()
FROM "ui_layout" AS moved
WHERE note.source LIKE 'settings.records:%'
  AND moved.page_key IN ('settings.lists', 'settings.events', 'settings.inventory', 'settings.imports')
  AND jsonb_path_exists(moved.layout, '$.** ? (@.id == $id)', jsonb_build_object('id', substr(note.source, length('settings.records:') + 1)));
--> statement-breakpoint
DELETE FROM "ui_layout" WHERE "page_key" = 'settings.records';

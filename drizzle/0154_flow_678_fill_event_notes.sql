-- FLOW-678: an event's notes are one rich-text block (event_notes, TipTap JSON).
-- Each event's three old text fields are copied into it so nothing is lost: the
-- Internal notes first, one paragraph per line, then, only when not empty, a bold
-- "Transportation" line and its text, and a bold "Guest allergies & dietary
-- restrictions" line and its text. The old columns stay (unread) until a later
-- release drops them, so the version serving during the deploy keeps working.
CREATE FUNCTION pg_temp.flow_678_paragraphs(body text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(jsonb_agg(
    CASE WHEN part.line = '' THEN jsonb_build_object('type', 'paragraph')
      ELSE jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', part.line))) END
    ORDER BY part.n), '[]'::jsonb)
  FROM regexp_split_to_table(btrim(COALESCE(body, ''), E' \t\r\n'), E'\r?\n') WITH ORDINALITY AS part(line, n)
  WHERE btrim(COALESCE(body, ''), E' \t\r\n') <> ''
$$;--> statement-breakpoint
CREATE FUNCTION pg_temp.flow_678_section(label text, body text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN btrim(COALESCE(body, ''), E' \t\r\n') = '' THEN '[]'::jsonb
    ELSE jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
      jsonb_build_object('type', 'text', 'text', label, 'marks', jsonb_build_array(jsonb_build_object('type', 'bold'))))))
      || pg_temp.flow_678_paragraphs(body) END
$$;--> statement-breakpoint
UPDATE "events" SET "event_notes" = jsonb_build_object('type', 'doc', 'content',
    pg_temp.flow_678_paragraphs("internal_notes")
    || pg_temp.flow_678_section('Transportation', "transportation_notes")
    || pg_temp.flow_678_section('Guest allergies & dietary restrictions', "guest_restrictions"))
WHERE "event_notes" IS NULL
  AND (btrim("internal_notes", E' \t\r\n') <> '' OR btrim("transportation_notes", E' \t\r\n') <> '' OR btrim("guest_restrictions", E' \t\r\n') <> '');--> statement-breakpoint
-- BEOs made before keep the event's transportation notes as their own; a new
-- BEO's start empty.
UPDATE "beos" SET "transportation_notes" = "events"."transportation_notes"
FROM "events"
WHERE "events"."id" = "beos"."event_id" AND "beos"."transportation_notes" = '' AND "events"."transportation_notes" <> '';--> statement-breakpoint
-- Saved layouts and field settings that place the dropped fields lose those
-- boxes, columns, glance tiles, filters and sorts, so no empty box remains.
CREATE FUNCTION pg_temp.flow_678_strip(doc jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  gone constant text[] := ARRAY['transportationNotes', 'internalNotes', 'guestRestrictions'];
  result jsonb;
  item jsonb;
  k text;
  v jsonb;
BEGIN
  IF jsonb_typeof(doc) = 'array' THEN
    result := '[]'::jsonb;
    FOR item IN SELECT value FROM jsonb_array_elements(doc) LOOP
      CONTINUE WHEN jsonb_typeof(item) = 'string' AND (item #>> '{}') = ANY (gone);
      CONTINUE WHEN jsonb_typeof(item) = 'object' AND ((item ->> 'field') = ANY (gone) OR (item ->> 'key') = ANY (gone));
      result := result || jsonb_build_array(pg_temp.flow_678_strip(item));
    END LOOP;
    RETURN result;
  ELSIF jsonb_typeof(doc) = 'object' THEN
    result := '{}'::jsonb;
    FOR k, v IN SELECT key, value FROM jsonb_each(doc) LOOP
      CONTINUE WHEN k = 'sort' AND jsonb_typeof(v) = 'object' AND (v ->> 'field') = ANY (gone);
      result := result || jsonb_build_object(k, pg_temp.flow_678_strip(v));
    END LOOP;
    RETURN result;
  END IF;
  RETURN doc;
END
$$;--> statement-breakpoint
UPDATE "ui_layout" SET "layout" = pg_temp.flow_678_strip("layout")
WHERE "layout"::text ~ '"(transportationNotes|internalNotes|guestRestrictions)"';--> statement-breakpoint
UPDATE "field_availability" SET "unavailable" = pg_temp.flow_678_strip("unavailable")
WHERE "unavailable"::text ~ '"(transportationNotes|internalNotes|guestRestrictions)"';--> statement-breakpoint
DROP FUNCTION pg_temp.flow_678_strip(jsonb);--> statement-breakpoint
DROP FUNCTION pg_temp.flow_678_section(text, text);--> statement-breakpoint
DROP FUNCTION pg_temp.flow_678_paragraphs(text);

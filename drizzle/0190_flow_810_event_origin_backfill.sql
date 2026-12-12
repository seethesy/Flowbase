-- FLOW-810: every event records how it started. New event now saves "app"
-- (Added in app) and BEO import "import"; before, both saved "manual", the same
-- as New lead. Sort the existing "manual" events once: one is a lead only if
-- New lead wrote its create audit row (entity_type 'lead', action 'create'),
-- or it came from the retired leads table (lead_id, whose own audit rows used
-- that id). Every other "manual" event, including rows written straight into
-- the database by earlier one-off imports (no audit rows at all), becomes
-- "app". Events already "import", "collector" or "webhook" are unchanged. The
-- notice says how many rows changed.
DO $$
DECLARE changed integer;
BEGIN
  UPDATE "events" AS e
  SET "channel" = 'app'
  WHERE e."channel" = 'manual'
    AND e."lead_id" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "audit_log" AS a
      WHERE a."entity_type" = 'lead'
        AND a."action" = 'create'
        AND a."entity_id" = e."id"
    );
  GET DIAGNOSTICS changed = ROW_COUNT;
  RAISE NOTICE 'FLOW-810: % manual events are now Added in app', changed;
END;
$$;

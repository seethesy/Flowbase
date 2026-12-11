-- FLOW-793: an event's salespeople live in event_salespeople, in order; the
-- first is the lead salesperson. events.assigned_salesperson_id stays readable
-- for one release as the first entry. Every event's current salesperson
-- becomes its list's only entry.
INSERT INTO "event_salespeople" ("event_id", "user_id", "position", "created_by", "updated_by")
SELECT e."id", e."assigned_salesperson_id", 0, e."updated_by", e."updated_by"
FROM "events" AS e
WHERE e."assigned_salesperson_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "event_salespeople" AS s WHERE s."event_id" = e."id");--> statement-breakpoint
-- A row written only through the column (an import, a seed, a test fixture)
-- keeps its list in step: the list becomes that one person, or empty. A list
-- the app wrote first (several people, the column set to its first entry)
-- is left alone.
CREATE OR REPLACE FUNCTION "events_sync_salespeople"() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE first_id uuid;
BEGIN
  SELECT s."user_id" INTO first_id FROM "event_salespeople" AS s
    WHERE s."event_id" = NEW."id" ORDER BY s."position", s."created_at", s."id" LIMIT 1;
  IF NEW."assigned_salesperson_id" IS NULL THEN
    DELETE FROM "event_salespeople" WHERE "event_id" = NEW."id";
  ELSIF first_id IS DISTINCT FROM NEW."assigned_salesperson_id" THEN
    DELETE FROM "event_salespeople" WHERE "event_id" = NEW."id";
    INSERT INTO "event_salespeople" ("event_id", "user_id", "position", "created_by", "updated_by")
      VALUES (NEW."id", NEW."assigned_salesperson_id", 0, NEW."updated_by", NEW."updated_by");
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "events_sync_salespeople" AFTER INSERT OR UPDATE OF "assigned_salesperson_id" ON "events"
	FOR EACH ROW EXECUTE FUNCTION "events_sync_salespeople"();

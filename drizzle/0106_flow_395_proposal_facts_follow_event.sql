-- FLOW-395: a proposal's client and salesperson are the Events record's. The
-- columns stay (lists filter and index on them) but are kept strictly in step:
-- a proposal always takes them from its event, and a change on the event
-- (from any page, import or merge) is copied to its proposals at once.
UPDATE "proposals" AS p
SET "client_id" = e."client_id", "assigned_salesperson_id" = e."assigned_salesperson_id"
FROM "events" AS e
WHERE e."id" = p."event_id"
  AND (p."client_id" IS DISTINCT FROM e."client_id"
    OR p."assigned_salesperson_id" IS DISTINCT FROM e."assigned_salesperson_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "proposals_follow_event"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT e."client_id", e."assigned_salesperson_id"
    INTO NEW."client_id", NEW."assigned_salesperson_id"
    FROM "events" AS e WHERE e."id" = NEW."event_id";
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "proposals_follow_event" BEFORE INSERT OR UPDATE OF "event_id", "client_id", "assigned_salesperson_id" ON "proposals"
	FOR EACH ROW EXECUTE FUNCTION "proposals_follow_event"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "events_sync_proposals"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "proposals"
    SET "client_id" = NEW."client_id", "assigned_salesperson_id" = NEW."assigned_salesperson_id"
    WHERE "event_id" = NEW."id";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "events_sync_proposals" AFTER UPDATE OF "client_id", "assigned_salesperson_id" ON "events"
	FOR EACH ROW
	WHEN (OLD."client_id" IS DISTINCT FROM NEW."client_id" OR OLD."assigned_salesperson_id" IS DISTINCT FROM NEW."assigned_salesperson_id")
	EXECUTE FUNCTION "events_sync_proposals"();

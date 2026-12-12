-- FLOW-811: a client's salespeople live in client_salespeople, in order; the
-- first is the lead salesperson. clients.assigned_salesperson_id stays readable
-- for one release as the first entry. Every client's current salesperson
-- becomes its list's only entry.
INSERT INTO "client_salespeople" ("client_id", "user_id", "position", "created_by", "updated_by")
SELECT c."id", c."assigned_salesperson_id", 0, c."updated_by", c."updated_by"
FROM "clients" AS c
WHERE c."assigned_salesperson_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "client_salespeople" AS s WHERE s."client_id" = c."id");--> statement-breakpoint
-- A row written only through the column (a seed, a test fixture, an older
-- path) keeps its list in step: the list becomes that one person, or empty. A
-- list the app wrote first (several people, the column set to its first entry)
-- is left alone.
CREATE OR REPLACE FUNCTION "clients_sync_salespeople"() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE first_id uuid;
BEGIN
  SELECT s."user_id" INTO first_id FROM "client_salespeople" AS s
    WHERE s."client_id" = NEW."id" ORDER BY s."position", s."created_at", s."id" LIMIT 1;
  IF NEW."assigned_salesperson_id" IS NULL THEN
    DELETE FROM "client_salespeople" WHERE "client_id" = NEW."id";
  ELSIF first_id IS DISTINCT FROM NEW."assigned_salesperson_id" THEN
    DELETE FROM "client_salespeople" WHERE "client_id" = NEW."id";
    INSERT INTO "client_salespeople" ("client_id", "user_id", "position", "created_by", "updated_by")
      VALUES (NEW."id", NEW."assigned_salesperson_id", 0, NEW."updated_by", NEW."updated_by");
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "clients_sync_salespeople" AFTER INSERT OR UPDATE OF "assigned_salesperson_id" ON "clients"
	FOR EACH ROW EXECUTE FUNCTION "clients_sync_salespeople"();

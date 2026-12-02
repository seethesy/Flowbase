-- FLOW-436 Q1 B: a dismissed Needs review cause comes back if it goes away and
-- is true again (a phone added, then removed). Whenever a record's date or
-- contact changes, by any path (Edit, intake, import, merge), the dismissal of
-- a cause that is no longer true is archived, so the next time the cause is
-- true the warning shows again.
CREATE OR REPLACE FUNCTION "lead_warning_dismissals_follow_event"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "lead_warning_dismissals"
  SET "archived_at" = now(), "updated_at" = now()
  WHERE "event_id" = NEW."id"
    AND "archived_at" IS NULL
    AND "warning" = 'needs_review'
    AND (("cause" = 'no_date' AND NOT NEW."date_tbd")
      OR ("cause" = 'no_contact' AND (btrim(NEW."contact_email") <> '' OR btrim(NEW."contact_phone") <> '')));
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "lead_warning_dismissals_follow_event" AFTER UPDATE OF "date_tbd", "contact_email", "contact_phone" ON "events"
	FOR EACH ROW EXECUTE FUNCTION "lead_warning_dismissals_follow_event"();

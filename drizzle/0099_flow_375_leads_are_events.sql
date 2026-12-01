ALTER TABLE "lead_duplicates" DROP CONSTRAINT "lead_duplicates_lead_id_leads_id_fk";
--> statement-breakpoint
ALTER TABLE "lead_duplicates" DROP CONSTRAINT "lead_duplicates_matched_lead_id_leads_id_fk";
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "received_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "channel" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "source" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "source_lead_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "source_lead_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "purchased" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "contact_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "contact_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "contact_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "contact_phone_digits" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "date_tbd" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "notes" jsonb;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "budget_cents" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "message" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "raw_payload" jsonb;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "lost_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "first_responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "merged_into_event_id" uuid;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "merged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "merged_by" uuid;--> statement-breakpoint
-- FLOW-375: leads become Events records. Every lead maps to one record: its
-- converted event, else its earliest linked event (live first), else a new
-- record with the lead's own id. Q3 (A): a lead with several events merges into
-- the earliest; the others stay separate records. An event is claimed by one
-- lead at most; a second lead that would claim it gets its own record.
CREATE TEMP TABLE "flow_375_candidates" AS
SELECT "l"."id" AS "lead_id", "l"."created_at" AS "lead_created_at",
  COALESCE(
    (SELECT "e"."id" FROM "events" "e" WHERE "e"."id" = "l"."converted_event_id"),
    (SELECT "e"."id" FROM "events" "e" WHERE "e"."lead_id" = "l"."id"
      ORDER BY ("e"."archived_at" IS NULL) DESC, "e"."created_at", "e"."id" LIMIT 1)
  ) AS "event_id"
FROM "leads" "l";
--> statement-breakpoint
CREATE TEMP TABLE "flow_375_map" AS
SELECT "c"."lead_id",
  CASE WHEN "c"."event_id" IS NOT NULL AND row_number() OVER (
    PARTITION BY "c"."event_id" ORDER BY "c"."lead_created_at", "c"."lead_id") = 1
  THEN "c"."event_id" ELSE "c"."lead_id" END AS "event_id",
  ("c"."event_id" IS NOT NULL AND row_number() OVER (
    PARTITION BY "c"."event_id" ORDER BY "c"."lead_created_at", "c"."lead_id") = 1) AS "existing"
FROM "flow_375_candidates" "c";
--> statement-breakpoint
-- Records already on events (no lead) keep their dates; received is when they
-- were created, and the contact is their point of contact (else the client).
UPDATE "events" SET "received_at" = "events"."created_at",
  "contact_name" = COALESCE(NULLIF("poc"."name", ''), "clients"."name", ''),
  "contact_email" = COALESCE("poc"."email", ''),
  "contact_phone" = COALESCE("poc"."phone", ''),
  "contact_phone_digits" = COALESCE("poc"."phone_digits", '')
FROM "events" "e"
LEFT JOIN "client_contacts" "poc" ON "poc"."id" = "e"."poc_contact_id"
LEFT JOIN "clients" ON "clients"."id" = "e"."client_id"
WHERE "events"."id" = "e"."id";
--> statement-breakpoint
-- A lead with no event yet becomes a new record with the lead's id. With no
-- event date, starts_at holds the received date (date_tbd); times are noon New
-- York until someone enters the real start time.
INSERT INTO "events" ("id", "created_at", "updated_at", "created_by", "updated_by", "archived_at",
  "title", "event_type", "starts_at", "address", "guest_count", "client_id", "lead_id",
  "assigned_salesperson_id", "status", "received_at", "channel", "source", "source_lead_id",
  "source_lead_url", "purchased", "contact_name", "contact_email", "contact_phone",
  "contact_phone_digits", "date_tbd", "notes", "budget_cents", "message", "raw_payload",
  "lost_reason", "first_responded_at", "merged_at", "merged_by")
SELECT "l"."id", "l"."created_at", "l"."updated_at", "l"."created_by", "l"."updated_by", "l"."archived_at",
  left(COALESCE(NULLIF(btrim("l"."event_name"), ''), NULLIF(btrim("l"."name"), ''), 'New inquiry'), 200),
  "l"."event_type",
  (COALESCE("l"."event_date", ("l"."received_at" AT TIME ZONE 'America/New_York')::date) + time '12:00')
    AT TIME ZONE 'America/New_York',
  left("l"."location", 500), "l"."guest_count", "l"."converted_client_id", "l"."id",
  "l"."assigned_salesperson_id", "l"."status", "l"."received_at", "l"."channel", "l"."source",
  "l"."source_lead_id", "l"."source_lead_url", "l"."purchased", "l"."name", "l"."email", "l"."phone",
  "l"."phone_digits", "l"."event_date" IS NULL, "l"."notes", "l"."budget_cents", "l"."message",
  "l"."raw_payload", "l"."lost_reason", "l"."first_responded_at", "l"."merged_at", "l"."merged_by"
FROM "leads" "l"
JOIN "flow_375_map" "m" ON "m"."lead_id" = "l"."id" AND NOT "m"."existing";
--> statement-breakpoint
INSERT INTO "event_status_history" ("event_id", "created_at", "updated_at", "created_by", "updated_by", "from_status", "to_status", "reason", "manual")
SELECT "l"."id", "l"."created_at", "l"."created_at", "l"."created_by", "l"."created_by", NULL, "l"."status", 'Lead (FLOW-375)', false
FROM "leads" "l"
JOIN "flow_375_map" "m" ON "m"."lead_id" = "l"."id" AND NOT "m"."existing";
--> statement-breakpoint
-- A converted lead merges into its event: the lead's details fill the event, the
-- event's own production details win where both have one, and the status is the
-- further of the two (Lost when either is Lost before Negotiation).
CREATE TEMP TABLE "flow_375_merged" AS
SELECT "e"."id" AS "event_id", "e"."status" AS "from_status",
  CASE
    WHEN "e"."status" = 'lost' THEN 'lost'
    WHEN "l"."status" = 'lost' AND "e"."status" IN ('inquiry', 'pitching', 'p_creation', 'p_sent') THEN 'lost'
    WHEN "l"."status" = 'lost' THEN "e"."status"
    WHEN array_position(ARRAY['inquiry','pitching','p_creation','p_sent','negotiation','closing','closed','preparation','finished'], "l"."status")
       > array_position(ARRAY['inquiry','pitching','p_creation','p_sent','negotiation','closing','closed','preparation','finished'], "e"."status")
      THEN "l"."status"
    ELSE "e"."status"
  END AS "to_status",
  "l".*
FROM "leads" "l"
JOIN "flow_375_map" "m" ON "m"."lead_id" = "l"."id" AND "m"."existing"
JOIN "events" "e" ON "e"."id" = "m"."event_id";
--> statement-breakpoint
UPDATE "events" SET
  "lead_id" = "x"."id",
  "status" = "x"."to_status",
  "client_id" = COALESCE("events"."client_id", "x"."converted_client_id"),
  "assigned_salesperson_id" = COALESCE("events"."assigned_salesperson_id", "x"."assigned_salesperson_id"),
  "guest_count" = COALESCE("events"."guest_count", "x"."guest_count"),
  "address" = CASE WHEN "events"."address" = '' AND "events"."venue_id" IS NULL THEN left("x"."location", 500) ELSE "events"."address" END,
  "event_type" = CASE WHEN "events"."event_type" = '' THEN "x"."event_type" ELSE "events"."event_type" END,
  "received_at" = "x"."received_at",
  "channel" = "x"."channel",
  "source" = "x"."source",
  "source_lead_id" = "x"."source_lead_id",
  "source_lead_url" = "x"."source_lead_url",
  "purchased" = "x"."purchased",
  "contact_name" = CASE WHEN "x"."name" <> '' THEN "x"."name" ELSE "events"."contact_name" END,
  "contact_email" = CASE WHEN "x"."email" <> '' THEN "x"."email" ELSE "events"."contact_email" END,
  "contact_phone" = CASE WHEN "x"."phone" <> '' THEN "x"."phone" ELSE "events"."contact_phone" END,
  "contact_phone_digits" = CASE WHEN "x"."phone" <> '' THEN "x"."phone_digits" ELSE "events"."contact_phone_digits" END,
  "notes" = "x"."notes",
  "budget_cents" = "x"."budget_cents",
  "message" = "x"."message",
  "raw_payload" = "x"."raw_payload",
  "lost_reason" = "x"."lost_reason",
  "first_responded_at" = "x"."first_responded_at",
  "updated_at" = now()
FROM "flow_375_merged" "x"
WHERE "events"."id" = "x"."event_id";
--> statement-breakpoint
INSERT INTO "event_status_history" ("event_id", "from_status", "to_status", "reason", "manual")
SELECT "event_id", "from_status", "to_status", 'Lead merged into this record (FLOW-375)', false
FROM "flow_375_merged" WHERE "from_status" <> "to_status";
--> statement-breakpoint
-- Merged-away leads (FLOW-110) point at the record their kept lead became.
UPDATE "events" SET "merged_into_event_id" = "kept"."event_id"
FROM "leads" "l"
JOIN "flow_375_map" "m" ON "m"."lead_id" = "l"."id"
JOIN "flow_375_map" "kept" ON "kept"."lead_id" = "l"."merged_into_lead_id"
WHERE "events"."id" = "m"."event_id" AND "kept"."event_id" <> "m"."event_id";
--> statement-breakpoint
-- Everything that pointed at a lead now points at its record.
CREATE TEMP TABLE "flow_375_duplicates" AS
SELECT DISTINCT ON ("a"."event_id", COALESCE("b"."event_id", "d"."matched_client_id"))
  "d"."id", "d"."created_at", "d"."updated_at", "d"."created_by", "d"."updated_by", "d"."archived_at",
  "a"."event_id" AS "lead_id", "b"."event_id" AS "matched_lead_id", "d"."matched_client_id",
  "d"."reason", "d"."status", "d"."resolved_at", "d"."resolved_by"
FROM "lead_duplicates" "d"
JOIN "flow_375_map" "a" ON "a"."lead_id" = "d"."lead_id"
LEFT JOIN "flow_375_map" "b" ON "b"."lead_id" = "d"."matched_lead_id"
WHERE "b"."event_id" IS DISTINCT FROM "a"."event_id"
ORDER BY "a"."event_id", COALESCE("b"."event_id", "d"."matched_client_id"), ("d"."status" = 'open') DESC, "d"."created_at", "d"."id";
--> statement-breakpoint
DELETE FROM "lead_duplicates";
--> statement-breakpoint
INSERT INTO "lead_duplicates" ("id", "created_at", "updated_at", "created_by", "updated_by", "archived_at",
  "lead_id", "matched_lead_id", "matched_client_id", "reason", "status", "resolved_at", "resolved_by")
SELECT "id", "created_at", "updated_at", "created_by", "updated_by", "archived_at",
  "lead_id", "matched_lead_id", "matched_client_id", "reason", "status", "resolved_at", "resolved_by"
FROM "flow_375_duplicates";
--> statement-breakpoint
UPDATE "communications" SET "event_id" = "m"."event_id", "lead_id" = NULL
FROM "flow_375_map" "m" WHERE "communications"."lead_id" = "m"."lead_id";
--> statement-breakpoint
UPDATE "activity_sessions" SET "record_id" = "m"."event_id"
FROM "flow_375_map" "m" WHERE "activity_sessions"."record_type" = 'lead' AND "activity_sessions"."record_id" = "m"."lead_id";
--> statement-breakpoint
UPDATE "audit_log" SET "entity_id" = "m"."event_id"
FROM "flow_375_map" "m" WHERE "audit_log"."entity_type" = 'lead' AND "audit_log"."entity_id" = "m"."lead_id";
--> statement-breakpoint
-- A lead's files belong to its record and show with the event's files.
UPDATE "attachments" SET "record_type" = 'event', "record_id" = "m"."event_id"
FROM "flow_375_map" "m" WHERE "attachments"."record_type" = 'lead' AND "attachments"."record_id" = "m"."lead_id";
--> statement-breakpoint
UPDATE "deletions" SET "entity_id" = "m"."event_id"
FROM "flow_375_map" "m" WHERE "deletions"."entity_type" = 'lead' AND "deletions"."entity_id" = "m"."lead_id";
--> statement-breakpoint
-- FLOW-398 Q1 (A): proposals FLOW-376 drafted at creation for records still at
-- Inquiry or Pitching, with nothing but generated drafts, are archived.
UPDATE "proposals" SET "archived_at" = now(), "updated_at" = now()
FROM "events" "e"
WHERE "e"."id" = "proposals"."event_id" AND "e"."status" IN ('inquiry', 'pitching')
  AND "proposals"."archived_at" IS NULL AND "proposals"."sent_at" IS NULL
  AND EXISTS (SELECT 1 FROM "proposal_versions" "v" WHERE "v"."proposal_id" = "proposals"."id")
  AND NOT EXISTS (SELECT 1 FROM "proposal_versions" "v" WHERE "v"."proposal_id" = "proposals"."id" AND "v"."draft" IS NULL);
--> statement-breakpoint
DROP TABLE "flow_375_duplicates", "flow_375_merged", "flow_375_map", "flow_375_candidates";
--> statement-breakpoint
-- FLOW-386: the lead page is retired (every record opens the Event page), so
-- its saved layout goes; its wording keys are listed in live-edit-renames.
DELETE FROM "ui_layout" WHERE "page_key" = 'leads.detail';
--> statement-breakpoint
-- The leads table is retired: kept read-only for old ids and the record.
CREATE FUNCTION "flow_375_leads_read_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'leads is retired (FLOW-375): leads are Events records';
END $$;
--> statement-breakpoint
CREATE TRIGGER "leads_read_only" BEFORE INSERT OR UPDATE OR DELETE ON "leads"
  FOR EACH ROW EXECUTE FUNCTION "flow_375_leads_read_only"();
--> statement-breakpoint
ALTER TABLE "lead_duplicates" ADD CONSTRAINT "lead_duplicates_lead_id_events_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_duplicates" ADD CONSTRAINT "lead_duplicates_matched_lead_id_events_id_fk" FOREIGN KEY ("matched_lead_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_merged_into_event_id_events_id_fk" FOREIGN KEY ("merged_into_event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_received_at_idx" ON "events" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "events_status_idx" ON "events" USING btree ("status");--> statement-breakpoint
CREATE INDEX "events_source_idx" ON "events" USING btree ("source","source_lead_id");--> statement-breakpoint
CREATE INDEX "events_contact_email_lower_idx" ON "events" USING btree (lower("contact_email"));--> statement-breakpoint
CREATE INDEX "events_contact_phone_idx" ON "events" USING btree ("contact_phone_digits");--> statement-breakpoint
CREATE INDEX "events_contact_name_trgm_idx" ON "events" USING gin ("contact_name" gin_trgm_ops);--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_channel_check" CHECK ("events"."channel" in ('collector', 'webhook', 'manual', 'import'));
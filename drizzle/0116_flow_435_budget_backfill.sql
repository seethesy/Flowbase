-- FLOW-435: a budget is text as typed. Every stored number of cents becomes the
-- same amount as text: whole dollars as "$3,000", otherwise "$123.45". The old
-- budget_cents column stays (the version still serving while this deploys
-- reads it) and is dropped in a later release.
UPDATE "events"
SET "budget" = '$' || CASE
  WHEN "budget_cents" % 100 = 0 THEN to_char("budget_cents" / 100, 'FM999,999,999,990')
  ELSE to_char("budget_cents" / 100.0, 'FM999,999,999,990.00')
END
WHERE "budget_cents" IS NOT NULL AND "budget" = '';--> statement-breakpoint
-- The Leads field is now "budget" (it was "budgetCents"): the Admin's saved
-- layouts (field boxes, custom card columns and filters) and Settings › Fields
-- choices follow the new key.
UPDATE "ui_layout"
SET "layout" = replace("layout"::text, '"budgetCents"', '"budget"')::jsonb
WHERE "layout"::text LIKE '%"budgetCents"%';--> statement-breakpoint
UPDATE "field_availability"
SET "unavailable" = replace("unavailable"::text, '"budgetCents"', '"budget"')::jsonb
WHERE "unavailable"::text LIKE '%"budgetCents"%';

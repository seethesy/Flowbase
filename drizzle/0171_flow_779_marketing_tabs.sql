-- FLOW-779: Marketing's Movies and Other Events tabs are one Events tab, and
-- Photos is Content. Each old tab's Notes text moves into the Events note, one
-- after the other under a line naming the tab it came from (Movies first);
-- an empty text is left out, and with both empty no Events note is made.
INSERT INTO "area_notes" ("key", "body", "created_by", "updated_by", "updated_at")
SELECT 'marketing.events',
  string_agg(
    CASE "key" WHEN 'marketing.movies' THEN 'From the Movies tab:' ELSE 'From the Other Events tab:' END || E'\n' || "body",
    E'\n\n' ORDER BY "key"),
  (array_agg("updated_by" ORDER BY "updated_at" DESC))[1],
  (array_agg("updated_by" ORDER BY "updated_at" DESC))[1],
  max("updated_at")
FROM "area_notes"
WHERE "key" IN ('marketing.movies', 'marketing.other-events') AND "archived_at" IS NULL AND btrim("body") <> ''
HAVING count(*) > 0
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
DELETE FROM "area_notes" WHERE "key" IN ('marketing.movies', 'marketing.other-events');--> statement-breakpoint
-- Role navigation (FLOW-284): Movies and Other Events leave every list. FLOW-752
-- put both on every role's list by default, so a list that hides both can't be
-- told from the default: Events starts visible, like the other new tabs, and
-- an Admin hides it in Settings › Navigation. A role that hid Photos hides
-- Content (same page, same address).
UPDATE "role_nav_hidden" SET "hidden" = (
  SELECT COALESCE(jsonb_agg(DISTINCT "keys"."key" ORDER BY "keys"."key"), '[]'::jsonb)
  FROM (
    SELECT CASE "item" WHEN 'marketing.photos' THEN 'marketing.content' ELSE "item" END AS "key"
    FROM jsonb_array_elements_text("role_nav_hidden"."hidden") AS "item"
    WHERE "item" NOT IN ('marketing.movies', 'marketing.other-events')
  ) AS "keys"
), "updated_at" = now()
WHERE "hidden" ?| ARRAY['marketing.movies', 'marketing.other-events', 'marketing.photos'];

-- FLOW-752: Marketing's Socials, Movies, Other Events, SEO and Website tabs
-- (FLOW-341) hold only notes, so every role hides them by default (FLOW-284
-- lists). Nothing is deleted: an Admin shows them again in Settings ›
-- Navigation. A role without a list gets one; every list keeps what it hid.
-- Keep the keys in step with marketingTabsHiddenByDefault (shared/nav-visibility.ts).
INSERT INTO "role_nav_hidden" ("role", "hidden")
SELECT "roles"."key", '[]'::jsonb FROM "roles"
WHERE "roles"."archived_at" IS NULL
ON CONFLICT ("role") DO NOTHING;--> statement-breakpoint
UPDATE "role_nav_hidden" SET "hidden" = (
  SELECT COALESCE(jsonb_agg(DISTINCT "keys"."key" ORDER BY "keys"."key"), '[]'::jsonb)
  FROM (
    SELECT "item" AS "key" FROM jsonb_array_elements_text("role_nav_hidden"."hidden") AS "item"
    UNION
    SELECT unnest(ARRAY['marketing.socials', 'marketing.movies', 'marketing.other-events', 'marketing.seo', 'marketing.website'])
  ) AS "keys"
), "updated_at" = now()
WHERE "archived_at" IS NULL;

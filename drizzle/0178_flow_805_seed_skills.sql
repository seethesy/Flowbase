-- FLOW-805: the seeded skill list (shared/skills.ts defaultSkills); Admins
-- change it on Settings › Lists › Skills.
INSERT INTO "skill_categories" ("name", "sort_order")
VALUES ('Bar', 0), ('Kitchen', 1), ('Service', 2), ('Operations', 3);
--> statement-breakpoint
INSERT INTO "skills" ("category_id", "name", "sort_order")
SELECT c."id", v."name", v."sort_order"
FROM (VALUES
  ('Bar', 'Bartending', 0), ('Bar', 'Barback', 1), ('Bar', 'Mixology', 2),
  ('Kitchen', 'Food handler certified', 0), ('Kitchen', 'Prep cook', 1), ('Kitchen', 'Grill', 2),
  ('Service', 'Serving', 0), ('Service', 'Banquet setup', 1), ('Service', 'Coffee service', 2),
  ('Operations', 'Stocking', 0), ('Operations', 'Driving', 1), ('Operations', 'Forklift', 2), ('Operations', 'Event setup', 3)
) AS v("category", "name", "sort_order")
JOIN "skill_categories" c ON c."name" = v."category" AND c."archived_at" IS NULL;

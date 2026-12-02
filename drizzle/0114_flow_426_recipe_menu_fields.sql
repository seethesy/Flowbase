ALTER TABLE "recipes" ADD COLUMN "subcategory" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "other_categories" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "allergen_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- FLOW-426: move the Recipes importer's stopgap description lines (FLOW-99)
-- into the new fields, once. Re-running the Menu tab import then changes nothing.
UPDATE "recipes" SET
  "subcategory" = coalesce(trim(substring("description" from '(?n)^Subcategory: (.*)$')), ''),
  "allergen_note" = coalesce(trim(substring("description" from '(?n)^Allergen note: (.*)$')), ''),
  "other_categories" = coalesce((
    select jsonb_agg(jsonb_build_object(
      'category', trim(split_part(t.entry, ' › ', 1)),
      'subcategory', trim(split_part(t.entry, ' › ', 2))) order by t.n)
    from unnest(string_to_array(substring("description" from '(?n)^Also on the menu under: (.*)$'), '; ')) with ordinality as t(entry, n)
    where trim(t.entry) <> ''), '[]'::jsonb),
  "description" = trim(both E'\n' from regexp_replace("description", '(?n)^(Subcategory|Also on the menu under|Allergen note): .*$\n?', '', 'g'))
WHERE "description" ~ '(?n)^(Subcategory|Also on the menu under|Allergen note): ';

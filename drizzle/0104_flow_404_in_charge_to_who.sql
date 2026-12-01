-- FLOW-404: Kitchen › Overview's single "In charge" becomes "Who" (several
-- people per menu item). Every line's In charge person becomes its first Who.
-- Safe to repeat. The old column stays until a later release drops it.
INSERT INTO "kitchen_menu_line_assignees" ("line_id", "user_id", "created_by", "updated_by")
SELECT "id", "in_charge_staff_id", "updated_by", "updated_by"
FROM "kitchen_menu_lines"
WHERE "in_charge_staff_id" IS NOT NULL
ON CONFLICT ("line_id", "user_id") DO NOTHING;

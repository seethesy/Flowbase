-- FLOW-688: Tasks offers Own (the tasks a person is assigned to, oversees or
-- created). Part Time Staff saw only those through a hard-wired rule while its
-- Tasks cell read Write, its old seeded level; that cell becomes Own, the new
-- seeded level, so nothing changes. A cell an Admin changed stays as it is.
UPDATE "role_permissions" SET "level" = 'own', "updated_at" = now()
	WHERE "area" = 'tasks' AND "level" = 'write' AND "archived_at" IS NULL
	AND "role" IN (SELECT "key" FROM "roles" WHERE "based_on" = 'part_time_staff');--> statement-breakpoint
-- FLOW-689: Marketing reads every event. Its Events and BEOs cells still at the
-- old seeded Own move to Read, the new seeded level; a cell an Admin changed
-- (None, Write) stays.
UPDATE "role_permissions" SET "level" = 'read', "updated_at" = now()
	WHERE "area" IN ('events', 'beos') AND "level" = 'own' AND "archived_at" IS NULL
	AND "role" IN (SELECT "key" FROM "roles" WHERE "based_on" = 'marketing');

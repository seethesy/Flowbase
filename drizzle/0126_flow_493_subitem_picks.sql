ALTER TABLE "pull_lists" ADD COLUMN "subitem_picks" jsonb DEFAULT '{}'::jsonb NOT NULL;

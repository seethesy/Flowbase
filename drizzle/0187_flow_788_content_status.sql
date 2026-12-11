-- FLOW-788: the content library's status replaces "Approved for marketing".
-- A photo that was approved is Ready to post; every other item stays New.
-- Safe to run again: only rows still at New change.
UPDATE "attachments"
SET "content_status" = 'ready_to_post'
WHERE "approved_for_marketing" = true
  AND "doc_type" = 'photo'
  AND "content_status" = 'new';

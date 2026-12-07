-- FLOW-660: Thumbtack leads arrived with only their id, because the first mapper
-- read the wrong fields. Re-run every Thumbtack receipt through the fixed mapper:
-- a re-run updates the stored lead by its Thumbtack id, and the lead's status,
-- assignment and received time stay. The Worker's job runner picks these up.
WITH "requeued" AS (
  INSERT INTO "jobs" ("type", "payload", "idempotency_key")
  SELECT 'ingest.process', jsonb_build_object('receiptId', receipt."id"),
    'ingest:' || receipt."id" || ':flow-660'
  FROM "ingest_receipts" AS receipt
  WHERE receipt."source" = 'thumbtack' AND receipt."archived_at" IS NULL
  ON CONFLICT ("idempotency_key") DO NOTHING
  RETURNING "id", "payload" ->> 'receiptId' AS "receipt_id"
)
UPDATE "ingest_receipts" AS receipt
SET "processed_at" = NULL, "job_id" = "requeued"."id"
FROM "requeued"
WHERE receipt."id"::text = "requeued"."receipt_id";

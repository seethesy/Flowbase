-- FLOW-503: the "R2 storage" usage metric (r2_bytes) becomes "Supabase Storage"
-- (storage_bytes), and the saved limits become the Supabase Pro plan's included
-- amounts. History and alerts already sent move to the new name, so nothing is
-- lost and no 70% / 90% alert is sent twice.
UPDATE "usage_counters" u SET "metric" = 'storage_bytes'
WHERE u."metric" = 'r2_bytes'
  AND NOT EXISTS (
    SELECT 1 FROM "usage_counters" s WHERE s."metric" = 'storage_bytes' AND s."period" = u."period"
  );--> statement-breakpoint
DELETE FROM "usage_counters" WHERE "metric" = 'r2_bytes';--> statement-breakpoint
UPDATE "notifications" n
SET "source_key" = 'usage:storage_bytes:' || substr(n."source_key", length('usage:r2_bytes:') + 1)
WHERE n."source_key" LIKE 'usage:r2\_bytes:%'
  AND NOT EXISTS (
    SELECT 1 FROM "notifications" o
    WHERE o."user_id" = n."user_id"
      AND o."source_key" = 'usage:storage_bytes:' || substr(n."source_key", length('usage:r2_bytes:') + 1)
  );--> statement-breakpoint
-- Supabase Pro: 100 GB of Storage and an 8 GB database disk per project
-- (shared/settings.ts SUPABASE_PRO_STORAGE_BYTES, SUPABASE_PRO_DISK_BYTES).
UPDATE "settings"
SET "value" = jsonb_set(
  "value",
  '{freeTierLimits}',
  (("value"->'freeTierLimits') - 'r2Bytes')
    || jsonb_build_object('storageBytes', 107374182400::bigint, 'supabaseBytes', 8589934592::bigint)
)
WHERE "key" = 'defaults' AND jsonb_typeof("value"->'freeTierLimits') = 'object';

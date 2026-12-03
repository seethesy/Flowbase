#!/usr/bin/env bash
# Nightly Postgres backup to Supabase Storage (FLOW-30, ADR-22; moved from R2 in
# FLOW-502). Runs from the private ops repo (ops-templates/backup.yml); see
# docs/restore.md. Never run it with secrets in this repo.
#
# Required environment:
#   DATABASE_URL                   Postgres connection string to dump
#   SUPABASE_S3_ENDPOINT           Storage S3 endpoint, https://<ref>.storage.supabase.co/storage/v1/s3
#   SUPABASE_S3_REGION             the project's region, e.g. us-east-1
#   SUPABASE_S3_ACCESS_KEY_ID      Storage S3 access key ID
#   SUPABASE_S3_SECRET_ACCESS_KEY  Storage S3 secret access key
# Optional:
#   BACKUP_BUCKET         default backups
#   BACKUP_PREFIX         key prefix inside the bucket, default production/
#   RETENTION_DAYS        default 30
#   PG_DUMP               pg_dump binary, default pg_dump (must match the server major version)
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${SUPABASE_S3_ENDPOINT:?SUPABASE_S3_ENDPOINT is required}"
: "${SUPABASE_S3_REGION:?SUPABASE_S3_REGION is required}"
: "${SUPABASE_S3_ACCESS_KEY_ID:?SUPABASE_S3_ACCESS_KEY_ID is required}"
: "${SUPABASE_S3_SECRET_ACCESS_KEY:?SUPABASE_S3_SECRET_ACCESS_KEY is required}"
bucket="${BACKUP_BUCKET:-backups}"
prefix="${BACKUP_PREFIX:-production/}"
retention_days="${RETENTION_DAYS:-30}"
pg_dump_bin="${PG_DUMP:-pg_dump}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

export AWS_ACCESS_KEY_ID="$SUPABASE_S3_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$SUPABASE_S3_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION="$SUPABASE_S3_REGION"
# Supabase Storage does not support the AWS CLI's default extra checksums
# (Content-MD5 / x-amz-checksum-*), so only send them when an API requires them.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
endpoint="${SUPABASE_S3_ENDPOINT%/}"

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
name="flowbase-$(date -u +%Y-%m-%dT%H%M%SZ).dump"
dump="$work_dir/$name"

# 1. Dump. Custom format is compressed (level 9) and restores with pg_restore.
# Only Flowbase's schemas: public (application tables) and drizzle (migration
# history). Supabase-managed schemas are recreated by the target project.
echo "Dumping database to $name"
if ! "$pg_dump_bin" --format=custom --compress=9 --no-owner --no-privileges \
  --schema=public --schema=drizzle --file="$dump" "$DATABASE_URL"; then
  echo "pg_dump failed; nothing was uploaded." >&2
  exit 1
fi
if [[ ! -s "$dump" ]]; then
  echo "pg_dump produced an empty file; nothing was uploaded." >&2
  exit 1
fi

# 2. Upload.
echo "Uploading s3://$bucket/$prefix$name"
aws s3 cp "$dump" "s3://$bucket/$prefix$name" --endpoint-url "$endpoint" --only-show-errors

# 3. Retention: only after a successful upload, only keys this script wrote.
keys="$(aws s3api list-objects-v2 --bucket "$bucket" --prefix "$prefix" \
  --endpoint-url "$endpoint" --query 'Contents[].Key' --output text)"
[[ "$keys" == "None" ]] && keys=""
expired="$(printf '%s\n' "$keys" | tr '\t' '\n' |
  node "$script_dir/backup-retention.mjs" --days "$retention_days")"
while IFS= read -r key; do
  [[ -z "$key" ]] && continue
  echo "Deleting expired backup $key"
  aws s3 rm "s3://$bucket/$key" --endpoint-url "$endpoint" --only-show-errors
done <<< "$expired"
echo "Backup complete: $prefix$name"

// Copies every file between R2 and Supabase Storage under the same keys and
// verifies each copy (FLOW-501). Run it on your own computer, never in CI, and
// never commit its settings or output (ADR-27). See docs/features/attachments.md.
//
// Usage:
//   node scripts/storage-copy.mjs [--dry-run] [--from r2|supabase] [--to supabase|r2]
// Default direction: --from r2 --to supabase. --dry-run writes nothing.
//
// Environment:
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY  R2 S3 key pair (read-only is enough as a source)
//   R2_BUCKET                       default flowbase-files
//   SUPABASE_S3_ENDPOINT, SUPABASE_S3_REGION              from Supabase → Storage → S3
//   SUPABASE_S3_ACCESS_KEY_ID, SUPABASE_S3_SECRET_ACCESS_KEY
//   STORAGE_BUCKET                  default files
//   DATABASE_URL                    optional, read only: lists unreferenced and missing keys
// Exits 1 when any object failed to copy or verify.
import postgres from "postgres";
import { createServer } from "vite";

async function referencedKeys() {
  if (!process.env.DATABASE_URL) return null;
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const rows = await sql`
      select variant->>'key' as key from attachments cross join lateral jsonb_array_elements(variants) variant
      union select docx->>'key' from proposal_versions where docx is not null
      union select pdf->>'key' from proposal_versions where pdf is not null`;
    return rows.map((row) => row.key).filter(Boolean);
  } finally {
    await sql.end();
  }
}

// Use the project's existing TypeScript loader; no extra runtime dependency.
const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
  // Server-side only: skip the browser dependency scan.
  optimizeDeps: { noDiscovery: true, entries: [] },
});
let exitCode = 1;
try {
  const { runCopy } = await server.ssrLoadModule("/worker/attachments/storage-copy.ts");
  ({ exitCode } = await runCopy(process.argv.slice(2), process.env, {
    referencedKeys,
    print: (line) => console.log(line),
  }));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Copy failed.");
} finally {
  await server.close();
}
process.exit(exitCode);

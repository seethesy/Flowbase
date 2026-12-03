import { s3Client, type S3Client, type S3Target } from "./s3";

// R2 ↔ Supabase Storage copy (FLOW-501), run by the developer from their own
// computer with scripts/storage-copy.mjs. Never in CI and never in the Worker.
// Copies every object under the same key with its content type, skips one the
// target already holds byte for byte, reads each copy back and compares hashes,
// and never deletes anything on either side.

export type StorageSide = "r2" | "supabase";
export type CopyArgs = { from: StorageSide; to: StorageSide; dryRun: boolean };

export function parseCopyArgs(argv: string[]): CopyArgs {
  const value = (name: string) => {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
  };
  const known = new Set(["--dry-run", "--from", "--to"]);
  for (const [index, arg] of argv.entries())
    if (arg.startsWith("--") && !known.has(arg)) throw new Error(`Unknown option ${arg}`);
    else if (!arg.startsWith("--") && !["--from", "--to"].includes(argv[index - 1] ?? "")) throw new Error(`Unexpected argument ${arg}`);
  const from = value("--from") ?? "r2";
  const to = value("--to") ?? (from === "r2" ? "supabase" : "r2");
  for (const side of [from, to])
    if (side !== "r2" && side !== "supabase") throw new Error(`--from and --to take r2 or supabase, not ${side}`);
  if (from === to) throw new Error("--from and --to must be different");
  return { from: from as StorageSide, to: to as StorageSide, dryRun: argv.includes("--dry-run") };
}

// The bucket settings for one side, from environment variables. Throws naming
// the first missing variable; never includes a value in the message.
export function sideTarget(side: StorageSide, env: Record<string, string | undefined>): S3Target {
  const need = (name: string) => {
    const found = env[name]?.trim();
    if (!found) throw new Error(`${name} is required`);
    return found;
  };
  if (side === "r2")
    return {
      endpoint: `https://${need("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
      region: "auto",
      bucket: env.R2_BUCKET?.trim() || "flowbase-files",
      accessKeyId: need("R2_ACCESS_KEY_ID"),
      secretAccessKey: need("R2_SECRET_ACCESS_KEY"),
    };
  return {
    endpoint: need("SUPABASE_S3_ENDPOINT"),
    region: need("SUPABASE_S3_REGION"),
    bucket: env.STORAGE_BUCKET?.trim() || "files",
    accessKeyId: need("SUPABASE_S3_ACCESS_KEY_ID"),
    secretAccessKey: need("SUPABASE_S3_SECRET_ACCESS_KEY"),
  };
}

// Supabase Storage's object name rule: letters, digits, "/" and
// _ - . ' , ! * & $ @ = ; : + ? ( ) and spaces.
const SUPABASE_KEY = /^[A-Za-z0-9_/!\-.*'() &$@=;:+,?]+$/;
export const supabaseAcceptsKey = (key: string) => SUPABASE_KEY.test(key);

export type CopyReport = {
  dryRun: boolean;
  from: StorageSide;
  to: StorageSide;
  objects: number;
  // Copied and verified (or, in a dry run, would be copied: missing on the target).
  copied: string[];
  copiedBytes: number;
  // Already on the target with identical content.
  skipped: string[];
  skippedBytes: number;
  // On the target with different content: overwritten (or would be, in a dry run).
  mismatched: string[];
  failed: { key: string; reason: string }[];
  rejectedNames: string[];
  // Only when referenced keys were given (DATABASE_URL).
  unreferenced: string[] | null;
  missingReferenced: string[] | null;
};

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const hash = async (bytes: ArrayBuffer) => hex(await crypto.subtle.digest("SHA-256", bytes));
const reason = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

export async function copyObjects(options: {
  source: S3Client;
  target: S3Client;
  from: StorageSide;
  to: StorageSide;
  dryRun: boolean;
  // Keys the database references (attachments.variants, proposal_versions.docx/.pdf).
  referencedKeys?: Iterable<string> | null;
  progress?: (line: string) => void;
}): Promise<CopyReport> {
  const { source, target, dryRun } = options;
  const report: CopyReport = {
    dryRun, from: options.from, to: options.to, objects: 0,
    copied: [], copiedBytes: 0, skipped: [], skippedBytes: 0, mismatched: [], failed: [], rejectedNames: [],
    unreferenced: null, missingReferenced: null,
  };
  const sourceKeys = new Set<string>();
  let token: string | undefined;
  // One listing page at a time, one object's bytes at a time.
  do {
    const page = await source.list(token);
    token = page.next;
    for (const { key, size } of page.objects) {
      report.objects += 1;
      sourceKeys.add(key);
      if (options.to === "supabase" && !supabaseAcceptsKey(key)) {
        report.rejectedNames.push(key);
        report.failed.push({ key, reason: "Supabase would reject this object name" });
        continue;
      }
      try {
        const existing = await target.head(key);
        let original: Awaited<ReturnType<S3Client["get"]>> = null;
        if (existing) {
          if (existing.size === size) {
            original = await source.get(key);
            const present = await target.get(key);
            if (original && present && (await hash(original.bytes)) === (await hash(present.bytes))) {
              report.skipped.push(key);
              report.skippedBytes += size;
              continue;
            }
          }
          report.mismatched.push(key);
        }
        if (dryRun) {
          if (!existing) {
            report.copied.push(key);
            report.copiedBytes += size;
          }
          continue;
        }
        original ??= await source.get(key);
        if (!original) throw new Error("disappeared from the source while copying");
        await target.put(key, original.bytes, original.contentType);
        const copy = await target.get(key);
        if (!copy || (await hash(copy.bytes)) !== (await hash(original.bytes)))
          throw new Error("the copy read back differs from the source");
        report.copied.push(key);
        report.copiedBytes += original.bytes.byteLength;
        options.progress?.(`copied ${key}`);
      } catch (error) {
        report.failed.push({ key, reason: reason(error) });
      }
    }
  } while (token);
  if (options.referencedKeys) {
    const referenced = new Set(options.referencedKeys);
    report.unreferenced = [...sourceKeys].filter((key) => !referenced.has(key)).sort();
    report.missingReferenced = [...referenced].filter((key) => !sourceKeys.has(key)).sort();
  }
  return report;
}

const mb = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;
export function formatReport(report: CopyReport): string {
  const list = (title: string, keys: string[] | null) =>
    keys === null ? [`${title}: not checked (DATABASE_URL not set)`]
      : [`${title}: ${keys.length}`, ...keys.map((key) => `  ${key}`)];
  const verb = report.dryRun ? "To copy" : "Copied";
  return [
    `${report.dryRun ? "Dry run (nothing written): " : ""}${report.from} -> ${report.to}`,
    `Objects in ${report.from}: ${report.objects}`,
    `${verb}: ${report.copied.length} (${mb(report.copiedBytes)})`,
    `Already present: ${report.skipped.length} (${mb(report.skippedBytes)})`,
    ...list(report.dryRun ? "Present with different content (would be overwritten)" : "Overwritten (content differed)", report.mismatched),
    `Failed: ${report.failed.length}`,
    ...report.failed.map((failure) => `  ${failure.key}: ${failure.reason}`),
    ...list("Names Supabase would reject", report.rejectedNames),
    ...list(`In ${report.from} but not referenced by any row`, report.unreferenced),
    ...list(`Referenced by a row but missing in ${report.from}`, report.missingReferenced),
  ].join("\n");
}

// The CLI: settings from the environment, referenced keys from the caller.
export async function runCopy(argv: string[], env: Record<string, string | undefined>, options: {
  referencedKeys?: () => Promise<Iterable<string> | null>;
  fetcher?: typeof fetch;
  print?: (line: string) => void;
} = {}): Promise<{ report: CopyReport; exitCode: number }> {
  const args = parseCopyArgs(argv);
  const source = s3Client(sideTarget(args.from, env), options.fetcher);
  const target = s3Client(sideTarget(args.to, env), options.fetcher);
  const referencedKeys = (await options.referencedKeys?.()) ?? null;
  const report = await copyObjects({ source, target, ...args, referencedKeys, progress: options.print });
  options.print?.(formatReport(report));
  return { report, exitCode: report.failed.length ? 1 : 0 };
}

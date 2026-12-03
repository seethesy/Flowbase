// @vitest-environment node
import { describe, expect, it } from "vitest";
import { s3Client } from "../../worker/attachments/s3";
import {
  copyObjects,
  parseCopyArgs,
  runCopy,
  sideTarget,
  supabaseAcceptsKey,
} from "../../worker/attachments/storage-copy";
import { fakeS3, mapStore, type StoredObject } from "./fake-s3";

// FLOW-501: the R2 → Supabase copy tool against two in-memory S3 endpoints.
// Keys and bytes are synthetic (ADR-27).
const env = {
  R2_ACCOUNT_ID: "acct",
  R2_ACCESS_KEY_ID: "r2-id",
  R2_SECRET_ACCESS_KEY: "r2-secret-value",
  SUPABASE_S3_ENDPOINT: "https://project.storage.supabase.co/storage/v1/s3",
  SUPABASE_S3_REGION: "us-east-1",
  SUPABASE_S3_ACCESS_KEY_ID: "sb-id",
  SUPABASE_S3_SECRET_ACCESS_KEY: "sb-secret-value",
};
const text = (value: string): StoredObject => ({ body: new TextEncoder().encode(value).buffer as ArrayBuffer, contentType: "image/jpeg" });
const read = (object: StoredObject | undefined) => object && new TextDecoder().decode(object.body);

function world(options: { tamper?: boolean } = {}) {
  const r2 = new Map<string, StoredObject>([
    ["venue/v1/a1/thumb.jpg", text("thumb-1")],
    ["venue/v1/a1/display.jpg", text("display-1")],
    ["beo/e1/ap1/beo.pdf", { ...text("%PDF-1"), contentType: "application/pdf" }],
  ]);
  const supabase = new Map<string, StoredObject>();
  const r2Fake = fakeS3(mapStore(r2), { bucket: "flowbase-files", region: "auto", pageSize: 2 });
  const sbFake = fakeS3(mapStore(supabase), {
    bucket: "files", basePath: "/storage/v1/s3", region: "us-east-1",
    tamper: options.tamper ? (key, body) => key.endsWith("display.jpg") ? new TextEncoder().encode("broken").buffer as ArrayBuffer : body : undefined,
  });
  // One fetch that routes by host, as the real script's would.
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes("r2.cloudflarestorage.com") ? r2Fake.fetch(input, init) : sbFake.fetch(input, init)) as typeof fetch;
  return { r2, supabase, r2Fake, sbFake, fetcher };
}
const writes = (requests: { method: string }[]) => requests.filter((request) => request.method !== "GET" && request.method !== "HEAD");

describe("copying R2 to Supabase", () => {
  it("copies and verifies every object, keeping keys and content types (AC1)", async () => {
    const w = world();
    const { report, exitCode } = await runCopy([], env, { fetcher: w.fetcher });
    expect(exitCode).toBe(0);
    expect(report).toMatchObject({ objects: 3, skipped: [], failed: [], mismatched: [] });
    expect(report.copied.sort()).toEqual([...w.r2.keys()].sort());
    expect(read(w.supabase.get("venue/v1/a1/display.jpg"))).toBe("display-1");
    expect(w.supabase.get("beo/e1/ap1/beo.pdf")?.contentType).toBe("application/pdf");
    expect(writes(w.r2Fake.requests)).toEqual([]);
  });

  it("copies nothing on a second run and exits 0; a new or changed object is copied (AC2)", async () => {
    const w = world();
    await runCopy([], env, { fetcher: w.fetcher });
    const before = w.sbFake.requests.length;
    const second = await runCopy([], env, { fetcher: w.fetcher });
    expect(second.exitCode).toBe(0);
    expect(second.report).toMatchObject({ copied: [], failed: [] });
    expect(second.report.skipped).toHaveLength(3);
    expect(writes(w.sbFake.requests.slice(before))).toEqual([]);
    w.r2.set("venue/v1/a2/thumb.jpg", text("new"));
    w.r2.set("venue/v1/a1/thumb.jpg", text("thumb-2"));
    const third = await runCopy([], env, { fetcher: w.fetcher });
    expect(third.report.copied.sort()).toEqual(["venue/v1/a1/thumb.jpg", "venue/v1/a2/thumb.jpg"]);
    expect(third.report.mismatched).toEqual(["venue/v1/a1/thumb.jpg"]);
    expect(read(w.supabase.get("venue/v1/a1/thumb.jpg"))).toBe("thumb-2");
  });

  it("reports a copy that reads back different and exits non-zero (AC3)", async () => {
    const w = world({ tamper: true });
    const { report, exitCode } = await runCopy([], env, { fetcher: w.fetcher });
    expect(exitCode).toBe(1);
    expect(report.failed).toEqual([{ key: "venue/v1/a1/display.jpg", reason: "the copy read back differs from the source" }]);
  });

  it("--dry-run makes no write request to either side and counts what it would do (AC4)", async () => {
    const w = world();
    w.supabase.set("venue/v1/a1/thumb.jpg", text("thumb-1"));
    w.supabase.set("beo/e1/ap1/beo.pdf", text("%PDF-2"));
    const { report, exitCode } = await runCopy(["--dry-run"], env, { fetcher: w.fetcher });
    expect(exitCode).toBe(0);
    expect([...writes(w.r2Fake.requests), ...writes(w.sbFake.requests)]).toEqual([]);
    expect(report).toMatchObject({
      dryRun: true, copied: ["venue/v1/a1/display.jpg"], copiedBytes: 9,
      skipped: ["venue/v1/a1/thumb.jpg"], mismatched: ["beo/e1/ap1/beo.pdf"],
    });
    expect(w.supabase.has("venue/v1/a1/display.jpg")).toBe(false);
  });

  it("reports a name Supabase would reject, a referenced key missing in R2 and an unreferenced object (AC5)", async () => {
    const w = world();
    w.r2.set("venue/v1/a3/plan#1.jpg", text("odd"));
    const printed: string[] = [];
    const { report, exitCode } = await runCopy([], env, {
      fetcher: w.fetcher,
      print: (line) => printed.push(line),
      referencedKeys: async () => ["venue/v1/a1/thumb.jpg", "venue/v1/a1/display.jpg", "venue/v1/a3/plan#1.jpg", "proposal/p1/v1/original.docx"],
    });
    expect(exitCode).toBe(1);
    expect(report.rejectedNames).toEqual(["venue/v1/a3/plan#1.jpg"]);
    expect(report.missingReferenced).toEqual(["proposal/p1/v1/original.docx"]);
    expect(report.unreferenced).toEqual(["beo/e1/ap1/beo.pdf"]);
    expect(w.supabase.has("venue/v1/a3/plan#1.jpg")).toBe(false);
    const output = printed.join("\n");
    expect(output).toContain("Names Supabase would reject: 1\n  venue/v1/a3/plan#1.jpg");
    expect(output).toContain("Referenced by a row but missing in r2: 1\n  proposal/p1/v1/original.docx");
    expect(output).toContain("In r2 but not referenced by any row: 1\n  beo/e1/ap1/beo.pdf");
    // Never prints a secret.
    expect(output).not.toContain("secret-value");
  });

  it("copies Supabase back to R2 with the same checks (AC6)", async () => {
    const w = world();
    w.r2.clear();
    w.supabase.set("venue/v1/a9/display.jpg", text("added-after-switch"));
    const { report, exitCode } = await runCopy(["--from", "supabase", "--to", "r2"], env, { fetcher: w.fetcher });
    expect(exitCode).toBe(0);
    expect(report).toMatchObject({ from: "supabase", to: "r2", copied: ["venue/v1/a9/display.jpg"] });
    expect(read(w.r2.get("venue/v1/a9/display.jpg"))).toBe("added-after-switch");
    expect(writes(w.sbFake.requests)).toEqual([]);
  });

  it("never deletes on either side", async () => {
    const w = world();
    w.supabase.set("only/in/supabase.jpg", text("keep"));
    await copyObjects({ source: s3Client(sideTarget("r2", env), w.fetcher), target: s3Client(sideTarget("supabase", env), w.fetcher),
      from: "r2", to: "supabase", dryRun: false });
    expect(w.supabase.has("only/in/supabase.jpg")).toBe(true);
    expect([...w.r2Fake.requests, ...w.sbFake.requests].some((request) => request.method === "POST" || request.method === "DELETE")).toBe(false);
  });
});

describe("settings and options", () => {
  it("parses the direction and dry run, and refuses anything else", () => {
    expect(parseCopyArgs([])).toEqual({ from: "r2", to: "supabase", dryRun: false });
    expect(parseCopyArgs(["--from", "supabase", "--to", "r2", "--dry-run"])).toEqual({ from: "supabase", to: "r2", dryRun: true });
    expect(parseCopyArgs(["--from", "supabase"])).toMatchObject({ to: "r2" });
    expect(() => parseCopyArgs(["--to", "r2"])).toThrow("must be different");
    expect(() => parseCopyArgs(["--from", "s3"])).toThrow("r2 or supabase");
    expect(() => parseCopyArgs(["--force"])).toThrow("Unknown option --force");
  });

  it("names a missing variable without printing any value", () => {
    expect(() => sideTarget("supabase", { ...env, SUPABASE_S3_SECRET_ACCESS_KEY: "" })).toThrow("SUPABASE_S3_SECRET_ACCESS_KEY is required");
    expect(sideTarget("r2", env)).toMatchObject({ endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto", bucket: "flowbase-files" });
    expect(sideTarget("supabase", env)).toMatchObject({ bucket: "files", region: "us-east-1" });
  });

  it("accepts the keys Flowbase generates and rejects names outside Supabase's rule", () => {
    expect(supabaseAcceptsKey("venue/0b9c1f2e-1111-4a4a-8888-123456789abc/a1/display.jpg")).toBe(true);
    expect(supabaseAcceptsKey("documents/d1/v1/it's (final), ok!.pdf")).toBe(true);
    expect(supabaseAcceptsKey("plan#1.jpg")).toBe(false);
    expect(supabaseAcceptsKey("menü.pdf")).toBe(false);
  });
});

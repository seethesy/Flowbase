// @vitest-environment node
import { describe, expect, it } from "vitest";
import { presignUrl } from "../../worker/attachments/presign";
import { fileStorage } from "../../worker/attachments/storage";

it("matches the AWS Signature V4 presigned URL example", async () => {
  // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
  const url = await presignUrl({
    method: "GET",
    host: "examplebucket.s3.amazonaws.com",
    path: "/test.txt",
    region: "us-east-1",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    expiresIn: 86400,
    now: new Date("2013-05-24T00:00:00Z"),
  });
  expect(url).toBe(
    "https://examplebucket.s3.amazonaws.com/test.txt" +
      "?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
      "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
      "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
      "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
  );
});

const storage = fileStorage({
  R2_ACCOUNT_ID: "acct",
  R2_BUCKET: "flowbase-files",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "secret",
});
const now = new Date("2026-10-22T09:00:00Z");

it("signs uploads for one exact type and size, expiring after 5 minutes", async () => {
  const url = new URL(
    await storage.uploadUrl("venue/v1/a1/display.jpg", "image/jpeg", 1234, 300, now),
  );
  expect(url.host).toBe("acct.r2.cloudflarestorage.com");
  expect(url.pathname).toBe("/flowbase-files/venue/v1/a1/display.jpg");
  expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(url.searchParams.get("X-Amz-Date")).toBe("20261022T090000Z");
  expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
    "content-length;content-type;host",
  );
  const other = new URL(
    await storage.uploadUrl("venue/v1/a1/display.jpg", "image/jpeg", 9999, 300, now),
  );
  expect(other.searchParams.get("X-Amz-Signature")).not.toBe(
    url.searchParams.get("X-Amz-Signature"),
  );
});

it("signs downloads that expire", async () => {
  const url = new URL(await storage.downloadUrl("client/c1/a1/original.pdf", 300, now));
  expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
});

it("refuses to sign without the R2 settings", () => {
  expect(() => fileStorage({ R2_BUCKET: "flowbase-files" })).toThrow(
    "File storage is not configured.",
  );
});

// FLOW-451: a signed link names the file itself, as a download or to open in the
// browser, and the name is covered by the signature.
describe("download names", () => {
  const key = "documents/d1/v1/original.pdf";
  const file = { fileName: "Luana Holiday Party – “125” déjà.pdf", contentType: "application/pdf" };

  it("signs a download with the stored name as an attachment", async () => {
    const url = new URL(await storage.downloadUrl(key, 300, now, { ...file, mode: "download" }));
    const disposition = url.searchParams.get("response-content-disposition")!;
    expect(disposition.startsWith('attachment; filename="')).toBe(true);
    expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent("Luana Holiday Party – “125” déjà.pdf")}`);
    // The plain fallback has no quotes or non-ASCII characters.
    expect(disposition).toContain('filename="Luana Holiday Party _ _125_ d_j_.pdf"');
    expect(url.searchParams.get("response-content-type")).toBe("application/pdf");
  });

  it("signs a view as inline with the same name", async () => {
    const url = new URL(await storage.downloadUrl(key, 300, now, { ...file, mode: "view" }));
    expect(url.searchParams.get("response-content-disposition")!.startsWith('inline; filename="')).toBe(true);
  });

  it("covers the extra parameters with the signature", async () => {
    const plain = new URL(await storage.downloadUrl(key, 300, now));
    const named = new URL(await storage.downloadUrl(key, 300, now, { ...file, mode: "download" }));
    const viewed = new URL(await storage.downloadUrl(key, 300, now, { ...file, mode: "view" }));
    const signatures = [plain, named, viewed].map((url) => url.searchParams.get("X-Amz-Signature"));
    expect(new Set(signatures).size).toBe(3);
    // Re-signing the parameters as they arrive at R2 gives the same signature,
    // so R2 (which signs what it receives) accepts the link.
    const query = Object.fromEntries([...named.searchParams].filter(([name]) => name.startsWith("response-")));
    const again = new URL(await presignUrl({
      method: "GET", host: named.host, path: named.pathname, region: "auto",
      accessKeyId: "key", secretAccessKey: "secret", expiresIn: 300, now, query,
    }));
    expect(again.searchParams.get("X-Amz-Signature")).toBe(named.searchParams.get("X-Amz-Signature"));
  });
});

const PINNED_R2_UPLOAD =
  "https://acct.r2.cloudflarestorage.com/flowbase-files/venue/v1/a1/display.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=key%2F20261022%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261022T090000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost&X-Amz-Signature=50bac1998ade8f1b0ab96fe0a6cdf276d50ddaf0bb3bd459a275ba0a43dc0b66";

// FLOW-500: with FILE_STORAGE_PROVIDER=supabase the same links are signed for
// Supabase Storage's S3 endpoint, path-style under /storage/v1/s3.
describe("Supabase Storage links", () => {
  const supabase = {
    FILE_STORAGE_PROVIDER: "supabase",
    STORAGE_BUCKET: "files",
    SUPABASE_S3_ENDPOINT: "https://project.storage.supabase.co/storage/v1/s3",
    SUPABASE_S3_REGION: "us-east-2",
    SUPABASE_S3_ACCESS_KEY_ID: "sb-key",
    SUPABASE_S3_SECRET_ACCESS_KEY: "sb-secret",
  };
  const links = fileStorage(supabase);
  const key = "documents/d1/v1/original.pdf";

  it("signs uploads for the Supabase host, path and region, pinned to one type and size (AC4)", async () => {
    const url = new URL(await links.uploadUrl("venue/v1/a1/display.jpg", "image/jpeg", 1234, 300, now));
    expect(url.host).toBe("project.storage.supabase.co");
    expect(url.pathname).toBe("/storage/v1/s3/files/venue/v1/a1/display.jpg");
    expect(url.searchParams.get("X-Amz-Credential")).toBe("sb-key/20261022/us-east-2/s3/aws4_request");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    // The signature covers the path including the /storage/v1/s3 base.
    const again = new URL(await presignUrl({
      method: "PUT", host: url.host, path: url.pathname, region: "us-east-2",
      accessKeyId: "sb-key", secretAccessKey: "sb-secret", expiresIn: 300, now,
      headers: { "content-length": "1234", "content-type": "image/jpeg" },
    }));
    expect(again.searchParams.get("X-Amz-Signature")).toBe(url.searchParams.get("X-Amz-Signature"));
  });

  it("signs downloads that expire, with the two response overrides for a named file (AC4)", async () => {
    const plain = new URL(await links.downloadUrl(key, 300, now));
    expect(plain.pathname).toBe(`/storage/v1/s3/files/${key}`);
    expect(plain.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(plain.searchParams.has("response-content-disposition")).toBe(false);
    const named = new URL(await links.downloadUrl(key, 300, now, { fileName: "Menü.pdf", contentType: "application/pdf", mode: "download" }));
    expect(named.searchParams.get("response-content-disposition")).toContain(`filename*=UTF-8''${encodeURIComponent("Menü.pdf")}`);
    expect(named.searchParams.get("response-content-type")).toBe("application/pdf");
    const viewed = new URL(await links.downloadUrl(key, 300, now, { fileName: "Menü.pdf", contentType: "application/pdf", mode: "view" }));
    expect(viewed.searchParams.get("response-content-disposition")!.startsWith("inline;")).toBe(true);
  });

  it("answers 503 when a Supabase setting is missing, even with R2 configured", () => {
    expect(() => fileStorage({
      ...supabase, SUPABASE_S3_ACCESS_KEY_ID: undefined,
      R2_ACCOUNT_ID: "acct", R2_BUCKET: "flowbase-files", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "secret",
    })).toThrow("File storage is not configured.");
  });

  it("signs exactly today's R2 links when the provider is unset or r2 (AC5)", async () => {
    const r2 = { R2_ACCOUNT_ID: "acct", R2_BUCKET: "flowbase-files", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "secret" };
    const file = { fileName: "Menu.pdf", contentType: "application/pdf", mode: "download" as const };
    for (const env of [{ ...r2, ...supabase, FILE_STORAGE_PROVIDER: undefined }, { ...r2, ...supabase, FILE_STORAGE_PROVIDER: "r2" }]) {
      expect(await fileStorage(env).uploadUrl("venue/v1/a1/display.jpg", "image/jpeg", 1234, 300, now))
        .toBe(await storage.uploadUrl("venue/v1/a1/display.jpg", "image/jpeg", 1234, 300, now));
      expect(await fileStorage(env).downloadUrl(key, 300, now, file)).toBe(await storage.downloadUrl(key, 300, now, file));
    }
    // Pinned from main before FLOW-500, so a change to R2 signing can't slip through.
    expect(await storage.uploadUrl("venue/v1/a1/display.jpg", "image/jpeg", 1234, 300, now)).toBe(PINNED_R2_UPLOAD);
  });
});

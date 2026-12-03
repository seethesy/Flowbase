import type { Bindings } from "../bindings";
import { ApiError } from "../hono";
import { contentDisposition, downloadFileName, type FileOpenMode } from "../../shared/file-names";
import { encodePath, presignUrl } from "./presign";
import { fileStorageProvider, supabaseStorageTarget } from "./s3";

type SigningTarget = {
  host: string;
  // Path before "/<bucket>/<key>": empty for R2, "/storage/v1/s3" for Supabase.
  basePath: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

// R2 (default) or Supabase Storage (FILE_STORAGE_PROVIDER=supabase, FLOW-500).
function signingTarget(env: Partial<Bindings>): SigningTarget | null {
  if (fileStorageProvider(env) === "supabase") {
    const target = supabaseStorageTarget(env);
    if (!target) return null;
    const endpoint = new URL(target.endpoint);
    return {
      host: endpoint.host,
      basePath: endpoint.pathname.replace(/\/+$/, ""),
      bucket: target.bucket,
      region: target.region,
      accessKeyId: target.accessKeyId,
      secretAccessKey: target.secretAccessKey,
    };
  }
  const {
    R2_ACCOUNT_ID: account,
    R2_BUCKET: bucket,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;
  if (!account || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { host: `${account}.r2.cloudflarestorage.com`, basePath: "", bucket, region: "auto", accessKeyId, secretAccessKey };
}

// Signed URLs for one bucket, on R2 or Supabase Storage. Without the provider's
// endpoint, bucket and key pair the attachment routes answer 503.
export function fileStorage(env: Partial<Bindings>) {
  const target = signingTarget(env);
  if (!target)
    throw new ApiError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "File storage is not configured.",
    );
  const { host, basePath, bucket, region, accessKeyId, secretAccessKey } = target;
  const sign = (
    method: "GET" | "PUT",
    key: string,
    expiresIn: number,
    now: Date,
    headers?: Record<string, string>,
    query?: Record<string, string>,
  ) =>
    presignUrl({
      method,
      host,
      path: encodePath(`${basePath}/${bucket}/${key}`),
      region,
      accessKeyId,
      secretAccessKey,
      expiresIn,
      now,
      headers,
      query,
    });
  return {
    // The browser must send exactly this type and length, so a ticket can't be
    // reused for a different or larger file.
    uploadUrl: (
      key: string,
      contentType: string,
      size: number,
      expiresIn: number,
      now: Date,
    ) =>
      sign("PUT", key, expiresIn, now, {
        "content-length": String(size),
        "content-type": contentType,
      }),
    // FLOW-451: a signed link on the storage origin ignores the page's
    // <a download="name">, so the link itself carries the response headers:
    // "attachment" with the file's real name for a Download, "inline" (same
    // name) to open it in the browser. Without a file the object is served as
    // stored (photos shown in <img>, files fetched by the browser).
    downloadUrl: (
      key: string,
      expiresIn: number,
      now: Date,
      file?: { fileName: string; contentType: string; mode: FileOpenMode },
    ) =>
      sign("GET", key, expiresIn, now, undefined, file ? {
        "response-content-disposition": contentDisposition(file.mode, downloadFileName(file.fileName, file.contentType)),
        "response-content-type": file.contentType,
      } : undefined),
  };
}

import type { Bindings } from "../bindings";

export async function verifyTurnstile(json: unknown, env: Partial<Bindings>, headers: Headers) {
  if (!env.TURNSTILE_SECRET_KEY) return true;
  const token = typeof json === "object" && json !== null
    ? (json as Record<string, unknown>).turnstileToken : undefined;
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token,
        remoteip: headers.get("CF-Connecting-IP") ?? undefined }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok && (await response.json() as { success?: unknown }).success === true;
  } catch { return false; }
}

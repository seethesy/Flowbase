import { connectionsSchema } from "./connections";
import { z } from "zod";
export const CRON_STALLED_MS = 15 * 60_000;
export const BACKUP_MISSED_MS = 36 * 60 * 60_000;
export const jobsHealth = (last: Date | null, now = new Date()): "ok" | "stalled" =>
  last && now.getTime() - last.getTime() <= CRON_STALLED_MS ? "ok" : "stalled";
export const backupMissed = (last: Date | null, now = new Date()) =>
  !last || now.getTime() - last.getTime() > BACKUP_MISSED_MS;
const count = z.number().nonnegative();
export const systemStatusSchema = z.object({
  connections: connectionsSchema,
  checkedAt: z.string(), appUrl: z.string().nullable(), database: z.enum(["reachable", "unreachable"]),
  version: z.string(), deployedAt: z.string().nullable(),
  jobs: z.object({ status: z.enum(["ok", "stalled"]), lastCompletedAt: z.string().nullable(), failed: count, waiting: count,
    failures: z.array(z.object({ id: z.uuid(), type: z.string(), at: z.string(), attempts: count, error: z.string() })) }).nullable(),
  storage: z.object({ provider: z.string(), bytes: count }).nullable(),
  backup: z.object({ missed: z.boolean(), successful: z.object({ at: z.string(), dumpBytes: count, filesCopied: count }).nullable(),
    restore: z.object({ result: z.enum(["passed", "failed", "skipped"]), tables: count.nullable(), expectedTables: count.nullable(), migrations: count.nullable(), expectedMigrations: count.nullable() }).nullable() }).nullable(),
  email: z.object({ configured: z.boolean(), sender: z.string().nullable(), lastSentAt: z.string().nullable() }),
});
export type SystemStatus = z.infer<typeof systemStatusSchema>;

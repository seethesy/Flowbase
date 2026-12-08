import { beforeEach, expect, it, vi } from "vitest";
const sql = vi.hoisted(() => Object.assign(vi.fn(), { end: vi.fn() }));
vi.mock("postgres", () => ({ default: vi.fn(() => sql) }));
import { checkDatabase } from "../../worker/health";

beforeEach(() => {
  sql.mockReset();
  sql.end.mockReset().mockResolvedValue(undefined);
});
it("reports a missing binding honestly", async () => {
  expect(await checkDatabase({ ASSETS: { fetch } })).toBe("not_configured");
  expect(sql).not.toHaveBeenCalled();
});
it.each([true, false])(
  "probes select 1 and closes the client (reachable=%s)",
  async (reachable) => {
    if (reachable) sql.mockResolvedValue([{ "?column?": 1 }]);
    else sql.mockRejectedValue(new Error("not reachable"));
    expect(
      await checkDatabase({
        ASSETS: { fetch },
        HYPERDRIVE: { connectionString: `postgres://ci-${reachable}` },
      }),
    ).toBe(reachable ? "reachable" : "unreachable");
    expect(sql.end).toHaveBeenCalledWith({ timeout: 1 });
  },
);
it("reuses a recent database probe", async () => {
  sql.mockResolvedValue([{ "?column?": 1 }]);
  const env = { ASSETS: { fetch }, HYPERDRIVE: { connectionString: "postgres://cache" } };
  expect(await checkDatabase(env)).toBe("reachable");
  expect(await checkDatabase(env)).toBe("reachable");
  expect(sql).toHaveBeenCalledTimes(1);
});

it.each([null, new Date(Date.now() - 16 * 60_000), new Date()])("reads the durable cron heartbeat (%s)", async (at) => {
  const { checkJobs } = await import("../../worker/health");
  sql.mockResolvedValue(at ? [{ last_completed_at: at }] : []);
  expect(await checkJobs({ ASSETS: { fetch }, HYPERDRIVE: { connectionString: `postgres://jobs-${at}` } }))
    .toBe(at && Date.now() - +at < 15 * 60_000 ? "ok" : "stalled");
  expect(sql.end).toHaveBeenCalled();
});
it("reports stalled when the heartbeat cannot be read", async () => {
  const { checkJobs } = await import("../../worker/health");
  sql.mockRejectedValue(new Error("offline"));
  expect(await checkJobs({ ASSETS: { fetch }, HYPERDRIVE: { connectionString: "postgres://jobs-offline" } })).toBe("stalled");
});

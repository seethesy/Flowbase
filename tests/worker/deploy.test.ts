import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const scripts: Record<string, string> = JSON.parse(read("package.json")).scripts;
// wrangler.jsonc allows full-line comments and trailing commas.
const wrangler = JSON.parse(
  read("wrangler.jsonc")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1"),
);
const steps = (script: string) => script.split("&&").map((step) => step.trim());

describe("production deploy (FLOW-25)", () => {
  it("builds, tests, migrates, deploys, then verifies, stopping at the first failing step", () => {
    expect(steps(scripts.deploy)).toEqual([
      "npm run build",
      "npm test",
      "npm run test:worker",
      "npm run deploy:migrate",
      "wrangler deploy --env production",
      "npm run deploy:verify",
    ]);
  });

  it("runs both unit test suites before touching the database (FLOW-173)", () => {
    const order = steps(scripts.deploy);
    const migrate = order.indexOf("npm run deploy:migrate");
    expect(order.indexOf("npm test")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("npm test")).toBeLessThan(migrate);
    expect(order.indexOf("npm run test:worker")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("npm run test:worker")).toBeLessThan(migrate);
  });

  it("checks production health after the Worker is uploaded", () => {
    expect(scripts["deploy:verify"]).toBe("node scripts/check-health.mjs");
    const order = steps(scripts.deploy);
    expect(order.indexOf("npm run deploy:verify")).toBe(
      order.indexOf("wrangler deploy --env production") + 1,
    );
  });

  it("refuses to migrate without an explicit DATABASE_URL", () => {
    expect(steps(scripts["deploy:migrate"])).toEqual([
      "node scripts/require-env.mjs DATABASE_URL",
      "drizzle-kit migrate",
    ]);
  });

  it("deploys the flowbase Worker with the production database", () => {
    expect(wrangler.env.production.name).toBe("flowbase");
    expect(wrangler.env.production.hyperdrive).toEqual([
      { binding: "HYPERDRIVE", id: "d6486e8ab1314d8ca1dbf5addf1036d0" },
    ]);
  });

  // FLOW-638: acecrm.cloud and www are custom domains, the workers.dev address
  // stays on (webhooks), and the Worker sees page requests so it can redirect them.
  it("serves acecrm.cloud and www as custom domains and keeps workers.dev", () => {
    expect(wrangler.env.production.routes).toEqual([
      { pattern: "acecrm.cloud", custom_domain: true },
      { pattern: "www.acecrm.cloud", custom_domain: true },
    ]);
    expect(wrangler.env.production.workers_dev).toBe(true);
    expect(wrangler.env.dev.routes).toBeUndefined();
    expect(wrangler.assets.run_worker_first).toBe(true);
    expect(wrangler.observability.logs.invocation_logs).toBe(false);
  });

  // FLOW-548: CI runs the full suite on a push to `main` and then moves the
  // `production` branch, which Workers Builds deploys. Actions itself never
  // deploys and holds no deploy credentials.
  it("is never run by GitHub Actions", () => {
    const ci = read(".github/workflows/ci.yml");
    expect(ci).not.toMatch(/wrangler (?:deploy|versions)|npm run deploy|deploy:migrate/);
    expect(ci).not.toMatch(/secrets\./);
  });
});

describe("non-production branches (FLOW-176)", () => {
  it("have no preview deploy script", () => {
    expect(scripts["deploy:preview"]).toBeUndefined();
    expect(Object.values(scripts).join("\n")).not.toContain("wrangler versions upload");
  });

  it("have no preview environment that could upload versions of the flowbase Worker", () => {
    expect(wrangler.env.preview).toBeUndefined();
    expect(Object.keys(wrangler.env).sort()).toEqual(["dev", "production"]);
  });
});

describe("require-env script", () => {
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, ["scripts/require-env.mjs", "DATABASE_URL"], {
      cwd: new URL("../../", import.meta.url),
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
    });

  it("fails when the variable is missing or empty", () => {
    expect(run({}).status).toBe(1);
    const empty = run({ DATABASE_URL: "" });
    expect(empty.status).toBe(1);
    expect(empty.stderr).toContain("DATABASE_URL");
  });

  it("passes when the variable is set", () => {
    expect(run({ DATABASE_URL: "postgres://example" }).status).toBe(0);
  });
});

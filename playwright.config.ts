import { defineConfig, devices } from "@playwright/test";
import { assertTestDatabaseUrl } from "./tests/db/test-database";
const browserDatabaseUrl = assertTestDatabaseUrl(process.env.DATABASE_URL);
// FLOW-554: `npm run verify:e2e` sets this in a cloud container whose own
// Chromium is not the build this Playwright version downloads (downloads are
// blocked there). CI and a Mac leave it unset and use Playwright's Chromium.
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const chromiumLaunch = chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {};
export default defineConfig({
  testDir: "./tests/e2e",
  // One disposable database, one Worker, deterministic per-test fixture resets.
  fullyParallel: false,
  workers: 1,
  globalSetup: "./tests/e2e/global-setup.ts",
  retries: process.env.CI ? 2 : 0,
  // Stop repeated systemic failures early instead of exhausting the CI budget.
  maxFailures: process.env.CI ? 3 : undefined,
  // FLOW-494: CI also records per-spec durations (e2e-timings/, uploaded per shard).
  reporter: process.env.CI
    ? [["github"], ["./tests/e2e/timing-reporter.ts"]]
    : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    // The service worker (FLOW-150) is exercised only by offline.spec.ts.
    serviceWorkers: "block",
  },
  webServer: {
    command:
      "npm run dev:worker -- --config tests/e2e/wrangler.jsonc --local --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
    env: {
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE:
        browserDatabaseUrl,
    },
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /offline\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], ...chromiumLaunch },
    },
    // Not run in CI since FLOW-286 (halves e2e time). Run it locally with
    // `npx playwright test --project=mobile`.
    {
      name: "mobile",
      testIgnore: /offline\.spec\.ts/,
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", ...chromiumLaunch },
    },
    // Safari is the target for offline BEOs (ADR-18, FLOW-150).
    {
      name: "webkit-offline",
      testMatch: /offline\.spec\.ts/,
      use: { ...devices["Desktop Safari"], serviceWorkers: "allow" },
    },
  ],
});

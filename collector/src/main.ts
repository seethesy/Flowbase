/// <reference types="node" />
import { CollectorConfigError, readCollectorConfig } from "./config.ts";
import { gmailMailbox } from "./email/gmail.ts";
import { runEmailCollector } from "./email/run.ts";
import { httpIngest } from "./ingest.ts";
import { isCollectionSlot } from "./window.ts";

// Entry point for the ops workflow (ops-templates/collector.yml). Reads the lead
// mailbox (FLOW-427) and, only when COLLECTOR_BROWSER_SITES=on, the lead sites:
//   node collector/src/main.ts            scheduled run, only in a collection slot
//   node collector/src/main.ts --any-time manual run
// Configuration comes from the environment; collector/README.md lists the names.
const anyTime = process.argv.includes("--any-time");
const log = (event: Record<string, unknown>) => console.log(JSON.stringify(event));

async function main() {
  // Checked first, so a run outside 8am–8pm New York time opens nothing.
  if (!anyTime && !isCollectionSlot(new Date())) {
    log({ event: "collector_skipped", reason: "outside_window" });
    return;
  }
  const config = readCollectorConfig(process.env);
  log({
    event: "collector_config",
    flowbaseUrl: config.flowbaseUrl,
    mailbox: config.email
      ? { lookbackDays: config.email.lookbackDays, customQuery: Boolean(config.email.query) }
      : null,
    sites: config.sites.map(({ module, origin, originFrom, hasCredentials }) => ({
      site: module.site,
      origin,
      originFrom,
      hasCredentials,
    })),
  });
  for (const warning of config.warnings) log({ event: "collector_config_warning", warning });

  const ingest = httpIngest({ baseUrl: config.flowbaseUrl, token: config.ingestToken, collectorToken: config.collectorToken });
  // Before anything is read, so a wrong URL or token fails in seconds with its name.
  await ingest.check?.();
  let failed = false;
  // The lead mailbox (FLOW-427): no browser needed.
  if (config.email) {
    const run = await runEmailCollector({
      mailbox: gmailMailbox(config.email.credentials),
      ingest,
      query: config.email.query,
      lookbackDays: config.email.lookbackDays,
      log,
    });
    if (run.status !== "ok") failed = true;
  }
  if (config.sites.length === 0) {
    if (failed) process.exitCode = 1;
    return;
  }
  // Browser sites only when COLLECTOR_BROWSER_SITES=on; Playwright loads only then.
  const [{ chromium }, { runCollector }, { fileStateStore }] = await Promise.all([
    import("@playwright/test"),
    import("./run.ts"),
    import("./state.ts"),
  ]);
  const result = await runCollector({
    modules: config.sites.map((site) => site.module),
    ingest,
    state: fileStateStore(config.stateDir, config.stateKey),
    launch: () => chromium.launch({ headless: true }),
    credentials: config.credentials,
    artifactsDir: config.artifactsDir,
    anyTime,
    log,
  });
  // A site that needs a login or is blocked is reported, not a failed run; an
  // error is, so the workflow keeps the failure screenshots.
  if (failed || result.runs.some((run) => run.status === "error")) process.exitCode = 1;
}

main().catch((error: Error) => {
  console.error(
    JSON.stringify({
      event: "collector_failed",
      error: error.message,
      ...(error instanceof CollectorConfigError ? { problems: error.problems } : {}),
    }),
  );
  process.exitCode = 1;
});

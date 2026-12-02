import { siteDefinitions, type SiteDefinition } from "./sites/index.ts";
import type { SiteContext, SiteModule } from "./types.ts";

// Reads the collector's configuration from the environment (the ops repo's Actions
// secrets, collector/README.md) and reports every problem at once, so one run
// shows everything left to set instead of failing on one name at a time. GitHub
// passes a secret that does not exist as an empty string, so blank means unset.
export type Env = Record<string, string | undefined>;

// The production Worker. Not a secret; FLOWBASE_URL overrides it.
export const DEFAULT_FLOWBASE_URL = "https://flowbase.sybertechlabs.workers.dev";

// A COLLECTOR_<SITE>_BASE_URL with one of these values turns that site off.
const OFF = new Set(["off", "false", "disabled", "none", "0"]);

export type ConfiguredSite = {
  module: SiteModule;
  origin: string;
  // Where the origin came from: the site's BASE_URL secret or the built-in one.
  originFrom: "env" | "default";
  hasCredentials: boolean;
};

export type CollectorConfig = {
  flowbaseUrl: string;
  ingestToken: string;
  stateKey: string;
  stateDir: string;
  artifactsDir: string;
  sites: ConfiguredSite[];
  credentials: (site: string) => SiteContext["credentials"];
  // Not fatal, but worth reading in the run log.
  warnings: string[];
};

export class CollectorConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(
      `The collector is not configured: ${problems.join(" ")} ` +
        "Set these as Actions secrets in the ops repo (collector/README.md, Ops repo setup).",
    );
    this.name = "CollectorConfigError";
    this.problems = problems;
  }
}

const read = (env: Env, name: string) => env[name]?.trim() ?? "";

// The origin of an http(s) URL; a bare host gets https://. A path is dropped,
// because each site module adds its own paths to the origin.
export function originOf(value: string, name: string): { origin: string; droppedPath: boolean } {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`${name} is not a valid URL.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error(`${name} must start with https://.`);
  if (!url.hostname) throw new Error(`${name} has no host name.`);
  return { origin: url.origin, droppedPath: url.pathname.replace(/\/+$/, "") !== "" };
}

const credentialPrefix = (site: string) =>
  `COLLECTOR_${site.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;

export function credentialsFrom(env: Env) {
  return (site: string): SiteContext["credentials"] => {
    const prefix = credentialPrefix(site);
    const username = read(env, `${prefix}_USERNAME`);
    const password = read(env, `${prefix}_PASSWORD`);
    return username && password ? { username, password } : undefined;
  };
}

// A site runs when its login is set or its BASE_URL is; BASE_URL=off turns it off.
function configureSite(
  definition: SiteDefinition,
  env: Env,
  problems: string[],
  warnings: string[],
): ConfiguredSite | undefined {
  const urlName = `COLLECTOR_${definition.env}_BASE_URL`;
  const userName = `COLLECTOR_${definition.env}_USERNAME`;
  const passName = `COLLECTOR_${definition.env}_PASSWORD`;
  const baseUrl = read(env, urlName);
  const username = read(env, userName);
  const password = read(env, passName);
  if (OFF.has(baseUrl.toLowerCase())) return undefined;
  if (Boolean(username) !== Boolean(password))
    warnings.push(
      `${username ? passName : userName} is not set, so ${definition.site} can only use a saved session.`,
    );
  const hasCredentials = Boolean(username && password);
  if (!baseUrl && !hasCredentials) return undefined;
  let origin = definition.origin;
  if (baseUrl) {
    try {
      const parsed = originOf(baseUrl, urlName);
      origin = parsed.origin;
      if (parsed.droppedPath) warnings.push(`${urlName} has a path; only ${origin} is used.`);
    } catch (error) {
      problems.push((error as Error).message);
      return undefined;
    }
  }
  return {
    module: definition.create(origin),
    origin,
    originFrom: baseUrl ? "env" : "default",
    hasCredentials,
  };
}

export function readCollectorConfig(
  env: Env,
  definitions: SiteDefinition[] = siteDefinitions,
): CollectorConfig {
  const problems: string[] = [];
  const warnings: string[] = [];
  const required = (name: string) => {
    const value = read(env, name);
    if (!value) problems.push(`${name} is not set.`);
    return value;
  };

  let flowbaseUrl = DEFAULT_FLOWBASE_URL;
  const flowbaseSetting = read(env, "FLOWBASE_URL");
  if (flowbaseSetting) {
    try {
      flowbaseUrl = originOf(flowbaseSetting, "FLOWBASE_URL").origin;
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  const ingestToken = required("INGEST_TOKEN_LEADS");
  const stateKey = required("COLLECTOR_STATE_KEY");

  const sites = definitions.flatMap(
    (definition) => configureSite(definition, env, problems, warnings) ?? [],
  );
  if (sites.length === 0)
    problems.push(
      "No lead site is enabled. Set COLLECTOR_<SITE>_USERNAME and COLLECTOR_<SITE>_PASSWORD " +
        `(or COLLECTOR_<SITE>_BASE_URL) for at least one of ${definitions.map((d) => d.env).join(", ")}.`,
    );
  if (problems.length > 0) throw new CollectorConfigError(problems);

  return {
    flowbaseUrl,
    ingestToken,
    stateKey,
    stateDir: read(env, "COLLECTOR_STATE_DIR") || ".collector-state",
    artifactsDir: read(env, "COLLECTOR_ARTIFACTS_DIR") || "collector-artifacts",
    sites,
    credentials: credentialsFrom(env),
    warnings,
  };
}

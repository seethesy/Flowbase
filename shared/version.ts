// The import attribute lets Node's ESM loader (Playwright specs that reach the
// Worker's system health code) read package.json as well as Vite and Wrangler.
import packageJson from "../package.json" with { type: "json" };
export const APP_VERSION = packageJson.version;

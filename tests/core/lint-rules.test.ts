import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// FLOW-546 AC1: the repo's ESLint config refuses the browser's confirm()
// (use confirmDialog, FLOW-537) and a raw z-index in a stylesheet (use a
// --z-* token, FLOW-526). Rules: eslint.config.js, scripts/eslint-z-index.mjs.

const eslint = new ESLint({ cwd: process.cwd() });
const rulesHit = async (code: string, filePath: string) =>
  (await eslint.lintText(code, { filePath }))[0].messages.flatMap((message) => (message.ruleId ? [message.ruleId] : []));

describe("lint rules (FLOW-546)", () => {
  it("fails on window.confirm( and a bare confirm( in app code", async () => {
    expect(await rulesHit('export const ask = () => window.confirm("Delete?");\n', "src/features/fixture/ask.ts")).toContain("no-restricted-properties");
    expect(await rulesHit('export const ask = () => confirm("Delete?");\n', "src/features/fixture/ask.ts")).toContain("no-restricted-globals");
  });

  it("fails on z-index: 50 in a component stylesheet, not on a token or in tokens.css", async () => {
    expect(await rulesHit(".menu { z-index: 50; }\n", "src/features/fixture/menu.css")).toEqual(["flowbase/no-raw-z-index"]);
    expect(await rulesHit(".menu { z-index: var(--z-popover); }\n.under { z-index: auto; }\n", "src/features/fixture/menu.css")).toEqual([]);
    expect(await rulesHit(":root { --z-popover: 50; }\n.x { z-index: 50; }\n", "src/styles/tokens.css")).toEqual([]);
  });
});

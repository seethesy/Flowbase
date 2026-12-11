import js from "@eslint/js";
import ts from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";
import css from "@eslint/css";
import liveCopy from "./scripts/eslint-live-copy.mjs";
import zIndex from "./scripts/eslint-z-index.mjs";
import colors from "./scripts/eslint-colors.mjs";
export default ts.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  // The JS and TS rules apply to code only; stylesheets get the CSS block below.
  ...[js.configs.recommended, ...ts.configs.recommended].map((config) => ({ files: ["**/*.{js,mjs,cjs,ts,tsx,mts,cts}"], ...config })),
  {
    files: ["scripts/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": hooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
  {
    // FLOW-546: confirmations use the shared Dialog (confirmDialog, FLOW-537),
    // never the browser's confirm(), which can't be styled, layered or tested.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-globals": ["error", { name: "confirm", message: "Use confirmDialog (FLOW-537) instead of the browser's confirm()." }],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "confirm", message: "Use confirmDialog (FLOW-537) instead of the browser's confirm()." },
        { object: "globalThis", property: "confirm", message: "Use confirmDialog (FLOW-537) instead of the browser's confirm()." },
      ],
    },
  },
  {
    // FLOW-546: every z-index in a stylesheet is a layer token (FLOW-526).
    files: ["src/**/*.css"],
    ignores: ["src/styles/tokens.css"],
    language: "css/css",
    languageOptions: { tolerant: true },
    plugins: { css, flowbase: zIndex },
    rules: { "flowbase/no-raw-z-index": "error" },
  },
  {
    // FLOW-815: every colour in a stylesheet is a token from tokens.css, so dark
    // mode swaps them in one place. The document renderers draw paper and keep
    // their own colours; printing (@media print, @page) is always on paper.
    files: ["src/**/*.css"],
    ignores: ["src/styles/tokens.css", "src/features/documents/render/**"],
    language: "css/css",
    languageOptions: { tolerant: true },
    plugins: { css, "flowbase-colors": colors },
    rules: { "flowbase-colors/no-raw-color": "error" },
  },
  {
    // FLOW-815: no colour literal in a component's inline style either. The
    // BEO PDF host renders paper for the PDF output.
    files: ["src/**/*.tsx"],
    ignores: ["src/features/documents/render/**", "src/features/beo/beo-download.tsx"],
    plugins: { "flowbase-colors": colors },
    rules: { "flowbase-colors/no-inline-color": "error" },
  },
  {
    // Every checkbox is a RoundCheck (FLOW-245) and every dropdown a Dropdown (FLOW-259).
    files: ["src/**/*.tsx"],
    ignores: ["src/components/ui/round-check.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='type'][value.value='checkbox']",
          message: "Use RoundCheck from src/components/ui/round-check.tsx instead of a raw checkbox.",
        },
        {
          // Every dropdown is the shared Dropdown (FLOW-259).
          selector: "JSXOpeningElement[name.name='select']",
          message: "Use Dropdown from src/components/ui/Dropdown.tsx instead of a native select.",
        },
      ],
    },
  },
  {
    // Screen wording is editable live (FLOW-240): wrap it in <T>, or useCopy for a
    // placeholder (FLOW-244, docs/live-text-editing.md). Print documents are out
    // of scope.
    files: ["src/features/**/*.tsx", "src/components/**/*.tsx"],
    ignores: [
      "src/components/print/**",
      "src/features/beo/print-sample.tsx",
      "src/features/beo/beo-print.tsx",
      "src/features/beo/offline-beos.tsx",
    ],
    plugins: { "live-copy": liveCopy },
    rules: { "live-copy/no-literal-text": "error" },
  },
);

import { importLeadResultSchema, type ImportLeadInput } from "../../shared/import-file-match";
import {
  importBatchResultSchema,
  importLogSchema,
  importModuleSchema,
  importRowPlanSchema,
  type ImportRow,
} from "../../shared/imports";
import { at, query, request } from "./core";

// Client for the data import API (FLOW-47).
export const importsApi = {
  modules: () => request(importModuleSchema.array(), "/api/imports/modules"),
  // FLOW-511: a proposal file's new lead, with its client linked or made.
  createLead: (input: ImportLeadInput) => request(importLeadResultSchema, "/api/imports/leads", "POST", input),
  module: (key: string) =>
    request(importModuleSchema, at("imports/modules", key)),
  list: (module?: string) =>
    request(importLogSchema.array(), `/api/imports${query({ module })}`),
  // One import's record (FLOW-614, its page).
  get: (id: string) => request(importLogSchema, at("imports", id)),
  dryRun: (module: string, rows: ImportRow[]) =>
    request(importRowPlanSchema.array(), "/api/imports/dry-run", "POST", {
      module,
      rows,
    }),
  start: (input: { module: string; fileName: string; rowCount: number }) =>
    request(importLogSchema, "/api/imports", "POST", input),
  batch: (id: string, rows: ImportRow[]) =>
    request(importBatchResultSchema, at("imports", id, "rows"), "POST", {
      rows,
    }),
  complete: (id: string) =>
    request(importLogSchema, at("imports", id, "complete"), "POST"),
};

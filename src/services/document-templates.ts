import {
  documentTemplateSchema,
  templateSummarySchema,
  type TemplateCreateInput,
  type TemplateDraftInput,
} from "../../shared/document-template";
import { at, request } from "./core";

// Settings › Templates (FLOW-515): the Admin's structured proposal and BEO templates.
export const documentTemplatesApi = {
  list: () => request(templateSummarySchema.array(), "/api/document-templates"),
  get: (id: string) => request(documentTemplateSchema, at("document-templates", id)),
  create: (input: TemplateCreateInput) => request(documentTemplateSchema, "/api/document-templates", "POST", input),
  save: (id: string, input: TemplateDraftInput) => request(documentTemplateSchema, at("document-templates", id), "PUT", input),
  publish: (id: string) => request(documentTemplateSchema, at("document-templates", id, "publish"), "POST", {}),
  makeDefault: (id: string) => request(documentTemplateSchema, at("document-templates", id, "default"), "POST", {}),
};

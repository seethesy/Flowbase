import { z } from "zod";
import { noteDocSchema, noteDocSummarySchema, type NoteSave } from "../../shared/notes";
import { request } from "./core";

// Notes docs (FLOW-355/356).
export const notesApi = {
  list: () => request(z.array(noteDocSummarySchema), "/api/notes"),
  pinned: () => request(noteDocSchema.nullable(), "/api/notes/pinned"),
  get: (id: string) => request(noteDocSchema, `/api/notes/${id}`),
  // A Note on a page: its doc, made from the layout's text on first read.
  forSource: (pageKey: string, itemId: string) => request(noteDocSchema, "/api/notes/source", "POST", { pageKey, itemId }),
  create: (title: string) => request(noteDocSchema, "/api/notes", "POST", { title }),
  save: (id: string, input: NoteSave) => request(noteDocSchema, `/api/notes/${id}`, "PUT", input),
  rename: (id: string, title: string) => request(noteDocSchema, `/api/notes/${id}`, "PATCH", { title }),
  archive: (id: string) => request(noteDocSummarySchema, `/api/notes/${id}/archive`, "POST"),
  restore: (id: string) => request(noteDocSummarySchema, `/api/notes/${id}/restore`, "POST"),
  pin: (id: string) => request(noteDocSchema, `/api/notes/${id}/pin`, "POST"),
  unpin: (id: string) => request(noteDocSchema, `/api/notes/${id}/unpin`, "POST"),
};

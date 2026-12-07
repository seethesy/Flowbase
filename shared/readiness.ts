import { z } from "zod";
import { id } from "./schema-primitives";

export const readinessKindSchema = z.enum(["responsibility", "schedule", "resource", "quantity", "data_gap"]);
export type ReadinessKind = z.infer<typeof readinessKindSchema>;
export const readinessCheckSchema = z.object({
  key: z.string(), kind: readinessKindSchema, question: z.string(), signature: z.string(),
  state: z.enum(["open", "answered", "dismissed"]), response: z.string().nullable(),
  respondedBy: id.nullable(), respondedAt: z.string().nullable(),
  dueAt: z.string().nullable().optional(),
  askedByName: z.string().optional(), askedAt: z.string().nullable().optional(),
  respondedByName: z.string().nullable().optional(),
});
export type ReadinessCheck = z.infer<typeof readinessCheckSchema>;
export const readinessResponseSchema = z.object({
  signature: z.string(), state: z.enum(["open", "answered", "dismissed"]),
  response: z.string().trim().max(2000).default(""),
});
export const readinessQuestionSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  dueAt: z.iso.datetime().nullable().default(null),
});

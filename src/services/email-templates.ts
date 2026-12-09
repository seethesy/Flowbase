import { z } from "zod";
import { communicationSchema } from "../../shared/communications";
import {
  emailFillSchema,
  emailTemplateSchema,
  type EmailAudience,
  type EmailTemplateInput,
} from "../../shared/email-templates";
import { request, requestOrNone } from "./core";

// Email templates and drafting from an event (FLOW-807).
const path = (...parts: string[]) => ["/api/email-templates", ...parts.map(encodeURIComponent)].join("/");
export const emailTemplatesApi = {
  list: (audience?: EmailAudience) =>
    request(z.array(emailTemplateSchema), audience ? `/api/email-templates?audience=${audience}` : "/api/email-templates"),
  create: (input: EmailTemplateInput) => request(emailTemplateSchema, path(), "POST", input),
  update: (id: string, input: EmailTemplateInput) => request(emailTemplateSchema, path(id), "PUT", input),
  archive: (id: string) => requestOrNone(z.null(), path(id, "archive"), "POST", {}),
  fill: (eventId: string) => request(emailFillSchema, `/api/email-templates/fill?eventId=${encodeURIComponent(eventId)}`),
  used: (id: string, eventId: string) => request(communicationSchema, path(id, "used"), "POST", { eventId }),
};

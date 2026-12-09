import { expect, it } from "vitest";
import { areaNoteSchema } from "../../shared/area-notes";
import { responseSchema } from "../e2e/response-contracts";
import { juniper } from "../e2e/fixtures";
import { productionListSchema, productionOverviewSchema } from "../../shared/production";
import { readinessCheckSchema } from "../../shared/readiness";
import {
  googleCalendarStatusSchema,
  googleConnectSchema,
  googleEventsSchema,
} from "../../shared/google-calendar";

it("rejects an API response that drifts from the shared browser contract", () => {
  const contract = responseSchema("/api/clients", "GET", 200);
  expect(contract.parse([juniper()])).toHaveLength(1);
  expect(() =>
    contract.parse([{ ...juniper(), contacts: "renamed-or-wrong-type" }]),
  ).toThrow();
  expect(() =>
    responseSchema("/api/new-unmapped-resource", "GET", 200),
  ).toThrow("Missing shared response contract");
});

it("maps production responses to their shared contracts", () => {
  const eventId = "e0000000-0000-4000-8000-000000000001";
  expect(responseSchema("/api/production/overview", "GET", 200)).toBe(productionOverviewSchema);
  expect(responseSchema(`/api/production/events/${eventId}`, "GET", 200)).toBe(productionListSchema);
  expect(responseSchema(`/api/production/events/${eventId}/readiness`, "GET", 200))
    .toEqual(readinessCheckSchema.array());
  expect(responseSchema(`/api/production/events/${eventId}/readiness/check-key`, "POST", 200))
    .toEqual(readinessCheckSchema.array());
});

it("maps the Google Calendar responses to their shared contracts (FLOW-268)", () => {
  expect(responseSchema("/api/google-calendar", "GET", 200)).toBe(googleCalendarStatusSchema);
  expect(responseSchema("/api/google-calendar", "DELETE", 200)).toBe(googleCalendarStatusSchema);
  expect(responseSchema("/api/google-calendar/connect", "POST", 200)).toBe(googleConnectSchema);
  expect(responseSchema("/api/google-calendar/events", "GET", 200)).toBe(googleEventsSchema);
});

it("maps the shared Marketing notes to their contract (FLOW-341)", () => {
  expect(responseSchema("/api/area-notes/marketing.socials", "GET", 200)).toBe(areaNoteSchema);
  expect(responseSchema("/api/area-notes/marketing.socials", "PUT", 200)).toBe(areaNoteSchema);
});

it("maps the email template responses to their shared contracts (FLOW-807)", async () => {
  const { emailFillSchema, emailTemplateSchema } = await import("../../shared/email-templates");
  const { communicationSchema } = await import("../../shared/communications");
  const templateId = "e8070000-0000-4000-8000-000000000001";
  expect(responseSchema("/api/email-templates", "GET", 200)).toEqual(emailTemplateSchema.array());
  expect(responseSchema("/api/email-templates", "POST", 201)).toBe(emailTemplateSchema);
  expect(responseSchema(`/api/email-templates/${templateId}`, "PUT", 200)).toBe(emailTemplateSchema);
  expect(responseSchema("/api/email-templates/fill", "GET", 200)).toBe(emailFillSchema);
  expect(responseSchema(`/api/email-templates/${templateId}/used`, "POST", 201)).toBe(communicationSchema);
});

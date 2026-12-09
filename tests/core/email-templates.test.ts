import { describe, expect, it } from "vitest";
import {
  GMAIL_URL_LIMIT,
  bodyText,
  clientEmailFields,
  emailFieldsFor,
  emailTemplateInputSchema,
  fillText,
  gmailComposeUrl,
  influencerEmailFields,
  missingFields,
  previewParts,
  seededEmailTemplates,
} from "../../shared/email-templates";

// FLOW-807: email templates' field filling, highlighting and the Gmail link.

const values = {
  client_first_name: "Olivia",
  client_name: "Olivia Reyes",
  event_name: "Fall gala",
  event_date: "Saturday, October 10, 2026",
  salesperson_name: "Jamie Cole",
  salesperson_email: "jamie@example.com",
  salesperson_phone: "",
  proposal_link: "",
};
const seeded = (name: string) => seededEmailTemplates.find((one) => one.name === name)!;

describe("filling", () => {
  it("AC1: Proposal sent fills the client's first name, event date and salesperson name", () => {
    const template = seeded("Proposal sent");
    const body = fillText(bodyText(template.body), values);
    expect(body).toContain("Hi Olivia,");
    expect(body).toContain("on Saturday, October 10, 2026");
    expect(body).toContain("Jamie Cole");
    expect(body).not.toMatch(/\{\{/);
    expect(fillText(template.subject, values)).toBe("Your proposal for Fall gala");
  });

  it("AC4: a field with no value shows as its label and is highlighted", () => {
    const filled = fillText("Call me at {{salesperson_phone}} about {{ venue }}.", values);
    expect(filled).toBe("Call me at [Salesperson phone] about [Venue].");
    expect(missingFields(filled)).toEqual(["Salesperson phone", "Venue"]);
    expect(previewParts(filled)).toEqual([
      { text: "Call me at ", missing: false },
      { text: "[Salesperson phone]", missing: true },
      { text: " about ", missing: false },
      { text: "[Venue]", missing: true },
      { text: ".", missing: false },
    ]);
  });

  it("leaves brackets that aren't a field as plain text", () => {
    expect(previewParts("Menu [draft] attached")).toEqual([{ text: "Menu [draft] attached", missing: false }]);
    expect(missingFields("Menu [draft] attached")).toEqual([]);
  });

  it("offers each audience its own fields", () => {
    expect(emailFieldsFor("clients")).toBe(clientEmailFields);
    expect(emailFieldsFor("influencers")).toBe(influencerEmailFields);
    expect(emailFieldsFor("influencers")).toContain("influencer_handle");
    expect(emailFieldsFor("clients")).not.toContain("influencer_handle");
  });

  it("seeds three Clients and two Influencers templates, each valid", () => {
    expect(seededEmailTemplates.filter((one) => one.audience === "clients").map((one) => one.name))
      .toEqual(["Follow-up after inquiry", "Proposal sent", "Deposit reminder"]);
    expect(seededEmailTemplates.filter((one) => one.audience === "influencers").map((one) => one.name))
      .toEqual(["Invitation to an event", "Thank you and results"]);
    for (const one of seededEmailTemplates) {
      expect(emailTemplateInputSchema.safeParse(one).success).toBe(true);
      // Only the audience's own fields.
      const used = [...`${one.subject} ${bodyText(one.body)}`.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]);
      for (const field of used) expect(emailFieldsFor(one.audience)).toContain(field);
    }
  });
});

describe("body text", () => {
  it("turns paragraphs, line breaks, lists and links into email text", () => {
    const text = bodyText({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Hi" }, { type: "hardBreak" }, { type: "text", text: "there" }] },
        { type: "bulletList", content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Menu" }] }] },
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Bar" }] }] },
        ] },
        { type: "orderedList", content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Sign" }] }] },
        ] },
        { type: "paragraph", content: [{ type: "text", text: "our site", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] },
      ],
    });
    expect(text).toBe("Hi\nthere\n\n• Menu\n• Bar\n\n1. Sign\n\nour site (https://example.com)");
  });

  it("is empty for an empty document", () => {
    expect(bodyText({ type: "doc", content: [{ type: "paragraph" }] })).toBe("");
    expect(bodyText(null)).toBe("");
  });
});

describe("Gmail", () => {
  it("AC2: builds a compose link with To, Subject and Body filled", () => {
    const url = gmailComposeUrl({ to: " olivia@example.com ", subject: "Your proposal & menu", body: "Hi Olivia,\n\nSee you soon." })!;
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://mail.google.com/mail/");
    expect(parsed.searchParams.get("view")).toBe("cm");
    expect(parsed.searchParams.get("to")).toBe("olivia@example.com");
    expect(parsed.searchParams.get("su")).toBe("Your proposal & menu");
    expect(parsed.searchParams.get("body")).toBe("Hi Olivia,\n\nSee you soon.");
  });

  it("offers no link when it would be too long, so the card falls back to Copy", () => {
    const body = "x".repeat(GMAIL_URL_LIMIT);
    expect(gmailComposeUrl({ to: "", subject: "Hi", body })).toBeNull();
    expect(gmailComposeUrl({ to: "", subject: "Hi", body: "x".repeat(1000) })).not.toBeNull();
  });
});

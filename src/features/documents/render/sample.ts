import { structuredDocumentSchema, type StructuredDocument } from "../../../../shared/structured-document";
import type { PublishedTemplate } from "../../../../shared/document-template";

// FLOW-515: Preview with a sample event in Settings › Templates. Invented
// values only (ADR-27).
export const SAMPLE_EVENT_VALUES: Record<string, string> = {
  eventTitle: "Sample Winter Gala",
  clientName: "Robin Example",
  phone: "(202) 555-0145",
  email: "robin@example.com",
  location: "12 Sample Street, Washington, DC",
  guestCount: "45",
  date: "December 5, 2026",
  duration: "4 hours",
  startTime: "7:00 PM",
  endTime: "11:00 PM",
  time: "7:00 PM – 11:00 PM",
  eventType: "Wedding",
  budget: "$10,000",
  salesperson: "Sam Sample",
};

export function sampleDocument(template: Pick<PublishedTemplate, "id" | "templateId" | "number">): StructuredDocument {
  return structuredDocumentSchema.parse({
    templateId: template.templateId,
    templateVersionId: template.id,
    templateVersion: template.number,
    values: SAMPLE_EVENT_VALUES,
    schedule: [
      { id: "s1", time: "7:00pm-8:00pm", description: "Cocktail hour" },
      { id: "s2", time: "8:00pm-9:30pm", description: "Dinner service" },
      { id: "s3", time: "9:30pm-11:00pm", description: "Dessert and dancing" },
    ],
    team: [{ id: "t1", name: "Avery Planner", title: "Event Lead", bio: "A short, made-up bio for the sample." }],
    catering: {
      perGuestCents: 4500,
      menuItems: [{ id: "m1", name: "Mini crab cakes", group: "Appetizers" }, { id: "m2", name: "Herb chicken", group: "Entrées" }],
      customItems: [{ id: "c1", name: "Hot Cocoa Bar", priceCents: 25000, details: "Marshmallows and peppermint sticks" }],
    },
    drinks: [
      { id: "d1", name: "Lemonade station", alcoholic: false, lines: ["Lemonade", "Iced tea"], priceCents: 18000 },
      { id: "d2", name: "Beer and wine", alcoholic: true, lines: ["Two beers", "Red and white wine"], priceCents: 90000 },
    ],
    staffing: [{ id: "st1", position: "Server", hourlyRateCents: 3500, hours: 5, count: 3 }],
    rentals: [{ id: "r1", item: "Round table", details: "60 in", category: "Tables", unitPriceCents: 1200, quantity: 6 }],
  });
}

export const SAMPLE_SALESPERSON = { name: "Sam Sample", title: "Event Designer", email: "sam@example.com", phone: "(202) 555-0100" };

import { z } from "zod";

// FLOW-483: each event shows or hides its own cards (the "Cards" dropdown beside
// the event's title), for everyone who opens it. An event with no choice for a
// card follows the Admin's default (Settings › Records › Event cards); once a
// card is toggled on an event, the event's choice wins. Event details is always
// shown and isn't listed. Per-event visibility combines with role visibility
// (FLOW-406/466) and "Show only when" (FLOW-469): a card shows only if all of
// them allow it. Ids are the event page's block ids.

export const eventCardGroups = [
  "Lead",
  "Event",
  "Sales",
  "Food & drinks",
  "Inventory",
  "Pull lists",
  "Operations",
  "Files & history",
] as const;
export type EventCardGroup = (typeof eventCardGroups)[number];

export type EventCard = { id: string; name: string; group: EventCardGroup };
// In the dropdown's order. New cards register here so they appear in the
// dropdown and in the defaults (FLOW-487 Drinks, FLOW-489 pull lists).
export const eventCards: readonly EventCard[] = [
  { id: "lead-duplicates", name: "Possible duplicates", group: "Lead" },
  { id: "lead-contact", name: "Lead contact", group: "Lead" },
  { id: "lead-source", name: "Lead source", group: "Lead" },
  { id: "lead-assignment", name: "Salesperson", group: "Lead" },
  { id: "lead-notes", name: "Lead notes", group: "Lead" },
  { id: "lead-payload", name: "Raw payload", group: "Lead" },
  { id: "event-notes", name: "Notes", group: "Event" },
  { id: "communication-log", name: "Communication log", group: "Event" },
  { id: "client", name: "Client", group: "Event" },
  { id: "proposal", name: "Proposals", group: "Sales" },
  { id: "booking", name: "Booking", group: "Sales" },
  { id: "payments", name: "Payments", group: "Sales" },
  { id: "beo", name: "BEO", group: "Sales" },
  { id: "kitchen-menu", name: "Kitchen menu", group: "Food & drinks" },
  { id: "drinks", name: "Drinks", group: "Food & drinks" },
  { id: "equipment-holds", name: "Equipment holds", group: "Inventory" },
  { id: "rental-requests", name: "Vendor rental requests", group: "Inventory" },
  { id: "consumable-needs", name: "Consumable needs", group: "Inventory" },
  { id: "rental-pull-list", name: "Rental Pull List", group: "Pull lists" },
  { id: "bar-pull-list", name: "Bar Pull List", group: "Pull lists" },
  { id: "misc-pull-list", name: "Misc Pull List", group: "Pull lists" },
  { id: "planning", name: "Planning progress", group: "Operations" },
  { id: "tasks", name: "Tasks", group: "Operations" },
  { id: "production", name: "Production", group: "Operations" },
  { id: "timeline", name: "Timeline", group: "Operations" },
  { id: "staff", name: "Staff", group: "Operations" },
  { id: "trucks", name: "Trucks", group: "Operations" },
  { id: "closeout", name: "Closeout", group: "Operations" },
  { id: "files", name: "Files", group: "Files & history" },
  { id: "history", name: "History", group: "Files & history" },
];
export const eventCardIds = eventCards.map((card) => card.id);
// Always shown and never listed.
export const ALWAYS_SHOWN_CARD = "event-details";
export const isEventCard = (id: string) => eventCardIds.includes(id);

// The Settings default: every card on except these (FLOW-483).
export const defaultHiddenEventCards: readonly string[] = ["drinks", "bar-pull-list", "misc-pull-list"];

// An event's choices: card id -> shown. Absent: the default.
export const eventCardChoicesSchema = z.record(z.string(), z.boolean());
export type EventCardChoices = z.infer<typeof eventCardChoicesSchema>;

// PUT /api/events/<id>/cards: the cards ticked or unticked, as one change.
export const eventCardChoiceInputSchema = z
  .object({
    cards: z
      .record(z.string().max(64), z.boolean())
      .refine((cards) => Object.keys(cards).length > 0, "Pick a card.")
      .refine((cards) => Object.keys(cards).every(isEventCard), "That isn't a card on the event page."),
  })
  .strict();
export type EventCardChoiceInput = z.infer<typeof eventCardChoiceInputSchema>;

export const eventCardStateSchema = z.object({
  // The event's own choices.
  choices: eventCardChoicesSchema,
  // The cards hidden on this event, defaults applied.
  hidden: z.array(z.string()),
  // The viewer may tick and untick (Events write).
  canEdit: z.boolean(),
});
export type EventCardState = z.infer<typeof eventCardStateSchema>;

// Whether a card shows on an event: the event's choice, else the default.
export function eventCardShown(id: string, choices: EventCardChoices, defaultHidden: readonly string[]): boolean {
  if (id === ALWAYS_SHOWN_CARD) return true;
  const choice = choices[id];
  return choice ?? !defaultHidden.includes(id);
}
export const hiddenEventCards = (choices: EventCardChoices, defaultHidden: readonly string[]) =>
  eventCardIds.filter((id) => !eventCardShown(id, choices, defaultHidden));

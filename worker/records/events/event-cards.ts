import { and, eq, inArray } from "drizzle-orm";
import type { Actor } from "../../../shared/access";
import {
  hiddenEventCards,
  type EventCardChoiceInput,
  type EventCardChoices,
  type EventCardState,
} from "../../../shared/event-cards";
import type { DbLike, Db } from "../../db/client";
import { eventCardChoices } from "../../db/schema";
import { can } from "../../policy";
import { businessDefaults } from "../beo/beo-parts";
import { findVisibleEvent, lockVisibleEvent } from "./events";

// FLOW-483: each event's own choice to show or hide its cards (the Cards
// dropdown). Not in the event's History (Q1 = No), so no audit row.

export async function eventCardChoicesOf(db: DbLike, eventId: string): Promise<EventCardChoices> {
  const rows = await db.select().from(eventCardChoices).where(eq(eventCardChoices.eventId, eventId));
  return Object.fromEntries(rows.map((row) => [row.cardId, row.shown]));
}

// The cards hidden on an event, Settings defaults applied: the BEO and the
// pull list printout leave these off.
export async function hiddenCardsOf(db: DbLike, eventId: string): Promise<string[]> {
  const [choices, defaults] = await Promise.all([eventCardChoicesOf(db, eventId), businessDefaults(db)]);
  return hiddenEventCards(choices, defaults.hiddenEventCards);
}

export async function getEventCards(db: Db, actor: Actor, eventId: string): Promise<EventCardState> {
  await findVisibleEvent(db, actor, eventId);
  const [choices, defaults] = await Promise.all([eventCardChoicesOf(db, eventId), businessDefaults(db)]);
  return {
    choices,
    hidden: hiddenEventCards(choices, defaults.hiddenEventCards),
    canEdit: can(actor, "events.write"),
  };
}

// Saves the ticked and unticked cards at once; the route requires Events write.
export async function setEventCards(db: Db, actor: Actor, eventId: string, input: EventCardChoiceInput): Promise<EventCardState> {
  await db.transaction(async (tx) => {
    await lockVisibleEvent(tx, actor, eventId);
    const cards = Object.entries(input.cards);
    await tx
      .delete(eventCardChoices)
      .where(and(eq(eventCardChoices.eventId, eventId), inArray(eventCardChoices.cardId, cards.map(([cardId]) => cardId))));
    await tx
      .insert(eventCardChoices)
      .values(cards.map(([cardId, shown]) => ({ eventId, cardId, shown, updatedBy: actor.userId })));
  });
  return getEventCards(db, actor, eventId);
}

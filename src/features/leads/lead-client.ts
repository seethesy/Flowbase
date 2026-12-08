import type { Lead } from "../../../shared/leads";

// FLOW-706: the Leads and Sales tables' Client column. The record's client when
// it has one, else the person who inquired, else nothing ("Unnamed lead").
export const leadClientName = (lead: Pick<Lead, "clientName" | "name">) =>
  lead.clientName?.trim() || lead.name.trim() || null;
// Needs review shows in those tables only for a lead with neither a client nor
// a contact name (a webhook lead that came without one, FLOW-660).
export const leadNeedsNameReview = (lead: Pick<Lead, "clientName" | "name">) => leadClientName(lead) === null;
// The Event column: the record's title, except that a lead that gave no event
// name has its person's name (or "New inquiry") as its title; that shows as the
// requested event type, or null for "Inquiry".
export function leadEventLabel(lead: Pick<Lead, "name" | "eventName" | "eventType" | "latestEvent">): string | null {
  const title = (lead.latestEvent?.title ?? lead.eventName ?? "").trim();
  const placeholder = !title || title === "New inquiry" || title.toLowerCase() === lead.name.trim().toLowerCase();
  if (!placeholder) return title;
  return lead.eventType.trim() || null;
}

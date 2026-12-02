import { clean, dollars, emailFrom, firstNumber, phoneFrom } from "../sites/fields.ts";
import type { ReadLead } from "../types.ts";

// Turns a lead site's new-lead notification email into a lead (FLOW-427). The lead
// sites email every new lead to the business mailbox, so reading those emails
// replaces signing in to each site. Only layouts seen in the real mailbox are
// parsed; anything else from a lead site is reported as unrecognized (by count, never
// by content) instead of becoming a guessed lead.

// One email as the Gmail reader hands it over: headers plus the plain-text body
// (or the HTML body turned into text when the email has no plain-text part).
export type NotificationEmail = {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  // When Gmail received it, ISO 8601.
  receivedAt: string;
  text: string;
};

export type EmailLead = ReadLead & { site: string; source: string };

export type ParsedEmail =
  | { kind: "lead"; lead: EmailLead }
  // Account mail from a lead site (password resets, invitations): not a lead.
  | { kind: "ignored"; site: string }
  // From a lead site, but in a layout this parser does not know.
  | { kind: "unrecognized"; site: string }
  // Not from a lead site at all.
  | { kind: "other" };

type LeadSite = {
  site: string;
  source: string;
  domains: string[];
  parse?: (email: NotificationEmail, address: string) => ParsedEmail;
};

const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
];

const pad = (value: number) => String(value).padStart(2, "0");

const validDate = (year: number, month: number, day: number) => {
  const value = `${year}-${pad(month)}-${pad(day)}`;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
};

// "Saturday, June 12, 2027", "June 12th 2027", "Sat 6/12/2027" or "2027-06-12" as
// YYYY-MM-DD, read as written (no time zone shift).
export function emailDate(value: string): string | null {
  const text = clean(value);
  const iso = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (numeric) return validDate(Number(numeric[3]), Number(numeric[1]), Number(numeric[2]));
  const named = text.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  if (named) {
    const month = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase());
    if (month >= 0) return validDate(Number(named[3]), month + 1, Number(named[2]));
  }
  return null;
}

// The address inside a From header: `"Name" <a@b.c>` or `a@b.c`.
export function addressOf(from: string) {
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
}

const domainMatches = (address: string, domain: string) => {
  const host = address.split("@")[1] ?? "";
  return host === domain || host.endsWith(`.${domain}`);
};

// Plain-text bodies carry tracking links as " ( https://… )" and phone links as
// "( tel:… )"; they are noise for field values.
const withoutLinks = (text: string) =>
  text.replace(/\(\s*(?:https?:|tel:|mailto:)[^)]*\)/gi, "").replace(/[ \t]+$/gm, "");

const lines = (text: string) => withoutLinks(text).replace(/\r\n?/g, "\n").split("\n");

// Blocks separated by blank lines, each as its trimmed non-empty lines.
const blocks = (text: string) =>
  withoutLinks(text)
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean))
    .filter((block) => block.length > 0);

// Perfect Venue: "New Booking Request from <name>". The body has the client's
// message, then label blocks (Desired Date, Event Name, Estimated Group Size,
// Contact Information, Venue …). The reply address carries the request's own id.
function parsePerfectVenue(email: NotificationEmail, address: string): ParsedEmail {
  const site = "perfect_venue";
  const subjectName = email.subject.match(/new booking request from\s+(.+)$/i)?.[1];
  if (!subjectName) {
    return /reset password|invitation|confirm|welcome/i.test(email.subject)
      ? { kind: "ignored", site }
      : { kind: "unrecognized", site };
  }
  const fields = new Map<string, string[]>();
  for (const block of blocks(email.text)) {
    const [label, ...values] = block;
    if (values.length && label.length <= 40 && !/[.!?]$/.test(label))
      fields.set(label.toLowerCase(), values);
  }
  const field = (...labels: string[]) => {
    for (const label of labels) {
      const value = fields.get(label);
      if (value) return value;
    }
    return [];
  };
  const contact = field("contact information", "contact");
  if (!contact.length) return { kind: "unrecognized", site };

  // The message sits between the greeting line and the "- <name>" attribution.
  const all = lines(email.text).map((line) => line.trim());
  const start = all.findIndex((line) => /new booking request/i.test(line));
  const end = all.findIndex((line, index) => index > start && /^-\s+\S/.test(line));
  const message =
    start >= 0 && end > start ? clean(all.slice(start + 1, end).join(" ")) : "";

  const contactText = contact.join(" ");
  const sourceLeadId =
    address.split("@")[0].match(/([0-9a-f]{8,})$/i)?.[1] ?? `gmail-${email.id}`;
  const guestText = field("estimated group size", "group size", "guest count", "guests").join(" ");
  const budgetText = field("budget", "estimated budget").join(" ");
  return {
    kind: "lead",
    lead: {
      site,
      source: "Perfect Venue",
      sourceLeadId,
      receivedAt: email.receivedAt,
      purchased: true,
      name: clean(contact[0]) || clean(subjectName),
      email: emailFrom(contactText),
      phone: phoneFrom(contactText),
      eventDate: emailDate(field("desired date", "event date", "date").join(" ")),
      guestCount: guestText ? firstNumber(guestText) : null,
      eventName: clean(field("event name").join(" ")),
      eventType: clean(field("event type").join(" ")),
      budgetCents: budgetText ? dollars(budgetText) : null,
      message,
      raw: {
        via: "email",
        gmailMessageId: email.id,
        desiredTime: clean(field("desired time", "start time", "time").join(" ")),
        budgetText: clean(budgetText),
      },
    },
  };
}

// The Knot / WeddingPro: "<name> sent you a new message" from the couple's relay
// address (…@member.theknot.com, stable per couple). The plain text has
// "New Message from <name> to …", the message, and a "Couple Info" block.
function parseWeddingPro(email: NotificationEmail, address: string): ParsedEmail {
  const site = "weddingpro";
  const all = lines(email.text).map((line) => line.trim());
  const header = all.findIndex((line) => /^new (?:message|lead|inquiry) from\s+.+\s+to\s+/i.test(line));
  if (header < 0 || !address.endsWith("@member.theknot.com")) {
    return { kind: "unrecognized", site };
  }
  const headerName = all[header].match(/^new (?:message|lead|inquiry) from\s+(.+?)\s+to\s+/i)?.[1];
  const isRule = (line: string) => /^[=-]{8,}$/.test(line);
  let from = header + 1;
  while (from < all.length && (isRule(all[from]) || !all[from])) from += 1;
  const stop = all.findIndex(
    (line, index) => index >= from && (/^reply:?$/i.test(line) || isRule(line)),
  );
  const message = clean(
    all
      .slice(from, stop > from ? stop : undefined)
      .join(" ")
      .replace(/<br\s*\/?>/gi, " "),
  );

  // "Key: value" lines after "Couple Info".
  const info = new Map<string, string>();
  const infoStart = all.findIndex((line) => /^couple info$/i.test(line));
  if (infoStart >= 0) {
    for (const line of all.slice(infoStart + 1)) {
      if (isRule(line)) break;
      const pair = line.match(/^([A-Za-z][A-Za-z ]{1,40}):\s*(.+)$/);
      if (pair) info.set(pair[1].toLowerCase(), clean(pair[2]));
    }
  }
  const guestText = info.get("guest count") ?? info.get("guests") ?? "";
  const budgetText = info.get("budget") ?? info.get("estimated budget") ?? "";
  const subjectName = clean(email.subject.replace(/sent you a new message.*$/i, "").replace(/^[^\p{L}]+/u, ""));
  return {
    kind: "lead",
    lead: {
      site,
      source: "WeddingPro",
      sourceLeadId: address.split("@")[0],
      receivedAt: email.receivedAt,
      purchased: true,
      name: clean(headerName) || subjectName,
      email: emailFrom(info.get("primary email") ?? "") || address,
      phone: phoneFrom(info.get("phone") ?? info.get("phone number") ?? ""),
      eventDate: emailDate(info.get("wedding date") ?? info.get("event date") ?? ""),
      guestCount: guestText ? firstNumber(guestText) : null,
      location: info.get("wedding location") ?? info.get("location") ?? "",
      eventType: "Wedding",
      budgetCents: budgetText ? dollars(budgetText) : null,
      message,
      raw: { via: "email", gmailMessageId: email.id, gmailThreadId: email.threadId, budgetText },
    },
  };
}

// The lead sites whose notifications the collector reads. Bark and Eventective
// have no parser yet: no sample of their new-lead email was available, so their
// emails are counted as unrecognized until one is.
export const leadSites: LeadSite[] = [
  {
    site: "perfect_venue",
    source: "Perfect Venue",
    domains: ["perfectvenue.com"],
    parse: parsePerfectVenue,
  },
  {
    site: "weddingpro",
    source: "WeddingPro",
    domains: ["theknot.com", "weddingpro.com", "weddingwire.com"],
    parse: parseWeddingPro,
  },
  { site: "bark", source: "Bark", domains: ["bark.com"] },
  { site: "eventective", source: "Eventective", domains: ["eventective.com"] },
];

// The Gmail search that finds these emails; the reader adds the look-back window.
export const defaultGmailQuery = `from:(${leadSites
  .flatMap((site) => site.domains)
  .join(" OR ")})`;

export function parseNotification(email: NotificationEmail): ParsedEmail {
  const address = addressOf(email.from);
  const site = leadSites.find((candidate) =>
    candidate.domains.some((domain) => domainMatches(address, domain)),
  );
  if (!site) return { kind: "other" };
  return site.parse ? site.parse(email, address) : { kind: "unrecognized", site: site.site };
}

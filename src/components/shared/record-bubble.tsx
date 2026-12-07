import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Building2, CalendarDays, ClipboardList, FileText, Inbox, MapPin, Package, Receipt, SquareCheck, User, type LucideIcon } from "lucide-react";
import { proposalPath } from "../../../shared/proposals";
import "./record-bubble.css";

// FLOW-662: a record's name in a bubble that opens its page, the one look for
// every clickable record (option A: pale green, thin green edge, a small icon
// for the record type). It never looks like a Status bubble, which is solid and
// never a link. Buttons, tabs, plain values and links that leave Flowbase stay
// as they are.

export const recordKinds = ["event", "client", "venue", "person", "proposal", "beo", "invoice", "document", "task", "lead", "item"] as const;
export type RecordKind = (typeof recordKinds)[number];

const icons: Record<RecordKind, LucideIcon> = {
  event: CalendarDays,
  client: Building2,
  venue: MapPin,
  person: User,
  proposal: FileText,
  beo: ClipboardList,
  invoice: Receipt,
  document: FileText,
  task: SquareCheck,
  lead: Inbox,
  item: Package,
};

// The page a record of each kind opens. A BEO lives under its event, so it
// passes its own `to`.
export function recordHref(kind: Exclude<RecordKind, "beo">, id: string): string {
  const key = encodeURIComponent(id);
  switch (kind) {
    case "event": return `/events/${key}`;
    case "client": return `/clients/${key}`;
    case "venue": return `/venues/${key}`;
    // A person's staff page (FLOW-608).
    case "person": return `/staff/${key}`;
    case "proposal": return proposalPath(id);
    case "invoice": return `/sales/invoices/${key}`;
    case "document": return `/documents/${key}`;
    case "task": return `/tasks/${key}`;
    case "lead": return `/leads/${key}`;
    case "item": return `/inventory/${key}`;
  }
}

// The record kind a registry link opens, from its route.
export function recordKindOf(href: string): RecordKind {
  if (/^\/events\/[^/]+\/beo\//.test(href)) return "beo";
  const [, area] = href.split("/");
  const byArea: Record<string, RecordKind> = {
    events: "event", clients: "client", venues: "venue", staff: "person", proposals: "proposal",
    documents: "document", tasks: "task", leads: "lead", inventory: "item",
  };
  if (href.startsWith("/sales/invoices/")) return "invoice";
  return byArea[area] ?? "document";
}

// Inside another link or button (a table's first cell that opens the row) a
// bubble can't be a link of its own: it keeps the look, and the row opens.
const InsideLink = createContext(false);
export function InsideRecordLink({ children }: { children: ReactNode }) {
  return <InsideLink.Provider value>{children}</InsideLink.Provider>;
}

type Target = { kind: Exclude<RecordKind, "beo">; id: string; to?: string } | { kind: RecordKind; to: string; id?: string };

export function RecordBubble({ children, className, ...target }: Target & { children: ReactNode; className?: string }) {
  const Icon = icons[target.kind];
  const nested = useContext(InsideLink);
  const to = target.to ?? recordHref(target.kind as Exclude<RecordKind, "beo">, target.id!);
  if (nested)
    return (
      <span className={className ? `record-bubble ${className}` : "record-bubble"} data-record-kind={target.kind}>
        <Icon aria-hidden="true" className="record-bubble__icon" />
        <span className="record-bubble__name">{children}</span>
      </span>
    );
  return (
    <Link to={to} className={className ? `record-bubble ${className}` : "record-bubble"} data-record-kind={target.kind}>
      <Icon aria-hidden="true" className="record-bubble__icon" />
      <span className="record-bubble__name">{children}</span>
    </Link>
  );
}

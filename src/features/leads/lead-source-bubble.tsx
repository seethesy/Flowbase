import { ArrowUpRight } from "lucide-react";
import { useCopy } from "../../app/copy";

// FLOW-701: a lead's Source as a bubble. With a link back to the source site it
// is a coloured link that opens that page in a new tab (and, being a link, never
// opens the lead's row); without one it is a grey bubble that does nothing.
export function safeSourceUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

// Known sites get their own tint; any other linked source uses the default one.
export function sourceTone(source: string): string {
  const key = source.toLowerCase();
  if (key.includes("thumbtack")) return "thumbtack";
  if (key.includes("knot")) return "knot";
  return "linked";
}

export function LeadSourceBubble({ source, url }: { source: string; url?: string | null }) {
  const label = useCopy("leads.inbox.source-link", "Open in {source}", { source });
  const href = safeSourceUrl(url);
  if (!source) return <>—</>;
  if (!href)
    return (
      <span className="lead-source lead-source--plain" onClick={(event) => event.stopPropagation()}>
        {source}
      </span>
    );
  return (
    <a className={`lead-source lead-source--${sourceTone(source)}`} href={href} target="_blank" rel="noopener noreferrer"
      aria-label={label} title={label} draggable={false} onClick={(event) => event.stopPropagation()}>
      {source}
      <ArrowUpRight aria-hidden="true" className="lead-source__mark" />
    </a>
  );
}

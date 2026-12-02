import { useState } from "react";
import { Link } from "react-router-dom";
import { TriangleAlert } from "lucide-react";
import {
  assignedElsewhereMessage,
  leadWarningLabels,
  needsReviewCauseLabels,
  type Lead,
  type LeadWarning,
  type NeedsReviewCause,
} from "../../../shared/leads";
import { FloatingPopover } from "../../app/live-edit/floating-popover";
import { Allowed } from "../../app/permissions";
import { T, LabelT } from "../../app/copy";
import { Button, ErrorText } from "../../components/shared";
import { leadsApi } from "../../services/leads";
import { businessDate } from "../leads/lead-shared";
import "../leads/leads.css";

// A record's warnings (FLOW-436): one badge to the right of the page title
// ("Needs review", or "2 warnings"), never inside a card. Clicking it lists why
// each warning shows, with a Dismiss button for whoever may edit the lead. A
// dismissal is for everyone and goes in the record's history.
export function RecordWarnings({ lead, onChanged }: { lead: Lead; onChanged: (lead: Lead) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const warnings = lead.warnings ?? [];
  if (!warnings.length) return null;
  const dismiss = async (warning: LeadWarning) => {
    setBusy(true);
    setError("");
    try {
      const next = await leadsApi.dismissWarning(lead.id, warning.kind);
      onChanged(next);
      if (!next.warnings?.length) setOpen(false);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="record-warnings">
      <button type="button" className="badge warning record-warnings-badge" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((current) => !current)}>
        <TriangleAlert size={13} aria-hidden />{" "}
        {warnings.length === 1
          ? <LabelT id="labels.lead-warning" value={warnings[0].kind}>{leadWarningLabels[warnings[0].kind]}</LabelT>
          : <T id="events.record-warnings.warnings" values={{ count: warnings.length }}>{"{count} warnings"}</T>}
      </button>
      {open && (
        <FloatingPopover className="record-warnings-popover" label="Warnings" onClose={() => setOpen(false)}>
          <ul className="record-warnings-list">
            {warnings.map((warning) => (
              <li key={warning.kind}>
                <strong><LabelT id="labels.lead-warning" value={warning.kind}>{leadWarningLabels[warning.kind]}</LabelT></strong>
                <ul>
                  {warning.causes.map((cause) => <li key={cause}><Cause lead={lead} warning={warning} cause={cause} /></li>)}
                </ul>
                <Allowed action="leads.update">
                  <Button variant="outline" disabled={busy} onClick={() => void dismiss(warning)}>
                    <T id="events.record-warnings.dismiss">Dismiss</T>
                  </Button>
                </Allowed>
              </li>
            ))}
          </ul>
          <ErrorText message={error} />
        </FloatingPopover>
      )}
    </span>
  );
}

// What prompted one cause, in plain words.
function Cause({ lead, warning, cause }: { lead: Lead; warning: LeadWarning; cause: string }) {
  if (warning.kind === "needs_review")
    return <LabelT id="labels.needs-review-cause" value={cause}>{needsReviewCauseLabels[cause as NeedsReviewCause] ?? cause}</LabelT>;
  const match = lead.duplicates?.find((duplicate) => duplicate.duplicateId === cause);
  if (match?.lead)
    return (
      <T id="events.record-warnings.looks-like-the-lead-from" values={{
        name: <Link to={`/events/${match.lead.id}`}>{match.lead.name || <T id="lead-detail.lead-detail.unnamed-lead">Unnamed lead</T>}</Link>,
        received: businessDate(match.lead.receivedAt),
      }}>{"Looks like the lead from {name} received {received}"}</T>
    );
  if (match?.client)
    return (
      <T id="events.record-warnings.looks-like-client" values={{
        name: <Link to={`/clients/${match.client.id}`}>{match.client.name}</Link>,
      }}>{"Looks like the client {name}"}</T>
    );
  // A match on a record this person can't see.
  return <>{lead.assignedElsewhere ? assignedElsewhereMessage : <T id="events.record-warnings.a-record-you-cant-see">Looks like a record you can't open.</T>}</>;
}

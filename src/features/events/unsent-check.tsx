import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { T } from "../../app/copy";
import { Button } from "../../components/shared";
import { paymentsApi } from "../../services/payments";
import { proposalsApi } from "../../services/proposals";

// FLOW-395 (Ash, 2026-12-01): a person may move a record to P Sent or Closed at
// any time.
// When no proposal has been sent on record (P Sent or Closed), or no payment
// has been recorded (Closed), a small alert asks first: "Yes, send" opens the
// primary proposal (the most recently created one) or, for a payment, the
// event page; "Already Sent" makes the move; "Dismiss" leaves the status.

export type UnsentKind = "proposal" | "payment";
type Pending = { kind: UnsentKind; eventId: string; proposalId: string | null; proceed: () => void };

// What hasn't happened yet for a move to `to`, or null when nothing is missing
// (or the check can't be made: it never blocks the move).
export async function unsentFor(eventId: string, to: string): Promise<{ kind: UnsentKind; proposalId: string | null } | null> {
  if (to !== "p_sent" && to !== "closed") return null;
  try {
    const list = await proposalsApi.list(eventId);
    const primary = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
    const proposalId = primary?.id ?? null;
    // P Sent and Closed both ask when no proposal has been sent on record.
    const details = await Promise.all(list.map((proposal) => proposalsApi.get(proposal.id)));
    const sent = details.some((proposal) => Boolean(proposal.sentAt));
    if (!sent) return { kind: "proposal", proposalId };
    if (to === "p_sent") return null;
    // Closed also asks when no payment has been recorded (Ash, 2026-12-01).
    const paid = (await paymentsApi.get(eventId)).payments.length > 0;
    return paid ? null : { kind: "payment", proposalId };
  } catch {
    return null;
  }
}

export function useUnsentCheck(): { check: (eventId: string, to: string, proceed: () => void) => Promise<void>; alert: ReactNode } {
  const [pending, setPending] = useState<Pending | null>(null);
  const navigate = useNavigate();
  const check = async (eventId: string, to: string, proceed: () => void) => {
    const missing = await unsentFor(eventId, to);
    if (!missing) proceed();
    else setPending({ ...missing, eventId, proceed });
  };
  const alert = pending && (
    <div className="unsent-alert" role="alertdialog" aria-labelledby="unsent-alert-text">
      <p id="unsent-alert-text">
        {pending.kind === "proposal" ? (
          <T id="events.unsent-alert.proposal">The proposal for this event has not been sent. Proceed?</T>
        ) : (
          <T id="events.unsent-alert.payment">The payment for this event has not been sent. Proceed?</T>
        )}
      </p>
      <div className="unsent-alert__actions">
        <Button
          onClick={() => {
            const { eventId, proposalId, kind } = pending;
            setPending(null);
            navigate(`/events/${eventId}${kind === "proposal" && proposalId ? `?proposal=${proposalId}` : ""}`);
          }}
        >
          <T id="events.unsent-alert.send">Yes, send</T>
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            const { proceed } = pending;
            setPending(null);
            proceed();
          }}
        >
          <T id="events.unsent-alert.already-sent">Already Sent</T>
        </Button>
        <Button variant="ghost" onClick={() => setPending(null)}>
          <T id="events.unsent-alert.dismiss">Dismiss</T>
        </Button>
      </div>
    </div>
  );
  return { check, alert };
}

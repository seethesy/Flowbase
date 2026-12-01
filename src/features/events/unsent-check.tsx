import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { T } from "../../app/copy";
import { Button } from "../../components/shared";
import { proposalsApi } from "../../services/proposals";

// FLOW-395 (Ash, 2026-12-01): a person may move a record to P Sent or Closed at
// any time. When its primary proposal (the most recently created one) hasn't
// been sent, or no contract has been signed, a small alert asks first:
// "Yes, send" opens the proposal to send it (sending moves the record on its
// own), "Already Sent" makes the move, "Dismiss" leaves the status as it was.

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
    if (to === "p_sent") {
      const sent = primary ? Boolean((await proposalsApi.get(primary.id)).sentAt) : false;
      return sent ? null : { kind: "proposal", proposalId };
    }
    const signed = (await proposalsApi.contracts(eventId)).length > 0;
    return signed ? null : { kind: "payment", proposalId };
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
            const { eventId, proposalId } = pending;
            setPending(null);
            navigate(`/events/${eventId}${proposalId ? `?proposal=${proposalId}` : ""}`);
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

import { useState } from "react";
import { formatBusinessDateTime } from "../../../shared/time";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { Link } from "react-router-dom";
import { allPages } from "../../services/core";
import { approvalsApi } from "../../services/approvals";
import { useResource } from "../../app/useResource";
import { Button, LoadingSkeleton, PageHeader, ErrorText } from "../../components/shared";
import { T, useCopy } from "../../app/copy";

export function ApprovalQueue() {
  const reasonForRejectionPlaceholder = useCopy("approval-queue.approval-queue.reason-for-rejection.placeholder", "Reason for rejection");
  const queue = useResource(["approval-queue"], () => allPages(approvalsApi.list));
  const [reason, setReason] = useState<Record<string, string>>({});
  // FLOW-513: "Edit, then approve": the approver's values by request and field.
  const [editing, setEditing] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState("");
  const decide = async (id: string, decision: "approve" | "reject") => {
    setError("");
    try {
      if (decision === "approve") await approvalsApi.approve(id, reason[id] ?? "", editing[id]);
      else await approvalsApi.reject(id, reason[id] ?? "");
      setEditing((current) => { const next = { ...current }; delete next[id]; return next; });
      queue.reload();
    } catch (cause) { setError((cause as Error).message); }
  };
  return <>
    <PageHeader pageKey="approvals.queue" title={<T id="approval-queue.approval-queue.approvals">Approvals</T>} subtitle={<T id="approval-queue.approval-queue.requests-waiting-for-your-decision">Requests waiting for your decision.</T>} eyebrow={<T id="approval-queue.approval-queue.workflow">WORKFLOW</T>} />
    <ErrorText message={error} />
    <PageGrid pageKey="approvals.queue">
    <Block id="queue" name="Requests" h={24}>
    {queue.error ? <ErrorText message={queue.error} /> : queue.loading && !queue.data ? <LoadingSkeleton /> :
      <div className="approval-queue">{queue.data?.map((approval) => <section key={approval.id} className="table-card" style={{ padding: 16, marginBottom: 12 }}>
        <h2>{approval.summary}</h2>
        <p>{approval.requester?.name ?? <T id="approval-queue.approval-queue.unknown-proposer">Unknown proposer</T>} · {formatBusinessDateTime(approval.createdAt)}</p>
        {approval.link && <Link to={approval.link}><T id="approval-queue.approval-queue.view-record">View record</T></Link>}
        {/* FLOW-513: a staff member's proposal title and bio, Now | Requested. */}
        {approval.subjectType === "staff_proposal_bio" && approval.proposedChange && (
          <table className="approval-compare" aria-label={`Changes in ${approval.summary}`}>
            <thead><tr>
              <th />
              <th><T id="approval-queue.approval-queue.now">Now</T></th>
              <th><T id="approval-queue.approval-queue.requested">Requested</T></th>
            </tr></thead>
            <tbody>{(["proposalTitle", "proposalBio"] as const).map((field) => {
              const change = approval.proposedChange?.[field];
              const edited = editing[approval.id]?.[field];
              return (
                <tr key={field}>
                  <th scope="row">{field === "proposalTitle" ? <T id="approval-queue.approval-queue.proposal-title">Proposal title</T> : <T id="approval-queue.approval-queue.proposal-bio">Proposal bio</T>}</th>
                  <td className="approval-compare-text">{String(change?.from ?? "") || "—"}</td>
                  <td className="approval-compare-text">
                    {edited === undefined ? (String(change?.to ?? "") || "—") : field === "proposalTitle" ? (
                      <input aria-label="Edited proposal title" maxLength={100} value={edited}
                        onChange={(event) => setEditing((current) => ({ ...current, [approval.id]: { ...current[approval.id], [field]: event.target.value } }))} />
                    ) : (
                      <textarea aria-label="Edited proposal bio" rows={4} maxLength={600} value={edited}
                        onChange={(event) => setEditing((current) => ({ ...current, [approval.id]: { ...current[approval.id], [field]: event.target.value } }))} />
                    )}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        {approval.canDecide && <div className="form-actions">
          <Button onClick={() => void decide(approval.id, "approve")}>
            {editing[approval.id] ? <T id="approval-queue.approval-queue.approve-edited">Approve edited</T> : <T id="approval-queue.approval-queue.approve">Approve</T>}
          </Button>
          {approval.subjectType === "staff_proposal_bio" && !editing[approval.id] && (
            <Button variant="outline" onClick={() => setEditing((current) => ({ ...current, [approval.id]: {
              proposalTitle: String(approval.proposedChange?.proposalTitle?.to ?? ""),
              proposalBio: String(approval.proposedChange?.proposalBio?.to ?? ""),
            } }))}><T id="approval-queue.approval-queue.edit-then-approve">Edit, then approve</T></Button>
          )}
          <input aria-label={`Rejection reason for ${approval.summary}`} placeholder={reasonForRejectionPlaceholder} data-copy-id="approval-queue.approval-queue.reason-for-rejection.placeholder"
            value={reason[approval.id] ?? ""} onChange={(event) => setReason((current) => ({ ...current, [approval.id]: event.target.value }))} />
          <Button variant="outline" onClick={() => void decide(approval.id, "reject")}><T id="approval-queue.approval-queue.reject">Reject</T></Button>
        </div>}
      </section>)}</div>}
    </Block>
    </PageGrid>
  </>;
}

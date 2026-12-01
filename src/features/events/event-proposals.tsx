import { formatBusinessDateTime } from "../../../shared/time";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, Plus } from "lucide-react";
import type { FlowEvent } from "../../../shared/core-records";
import { StatusPill } from "../../components/ui/status-pill";
import { proposalPath, type Proposal } from "../../../shared/proposals";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import {
  Button,
  FormField,
  LoadingSkeleton,
  Section,
  ErrorText,
  FormDrawer,
  rowOpenProps,
} from "../../components/shared";
import { proposalsApi } from "../../services/proposals";
import { DeleteProposalButton } from "../sales/delete-proposal";
import "./event-proposals.css";
import { T } from "../../app/copy";

// The event's proposals (FLOW-122) on the event hub: each one's stage, salesperson
// and current version. A proposal opens on its own page (FLOW-419,
// /proposals/<id>), where its stage, versions and history are, and time spent
// there is credited to it (FLOW-167).

const stamp = formatBusinessDateTime;

export function EventProposalsSection({
  event,
  onEventChanged,
}: {
  event: FlowEvent;
  // Losing the last open proposal moves the event to Lost (FLOW-122 AC2).
  onEventChanged: () => void;
}) {
  const list = useResource(["event-proposals", event.id], () =>
    proposalsApi.list(event.id),
  );
  const contracts = useResource(["event-contracts", event.id], () => proposalsApi.contracts(event.id));
  const addendums = useResource(["event-addendums", event.id], () => proposalsApi.addendums(event.id));
  const { can } = usePermissions();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  // FLOW-419: a proposal opens its own page.
  const open = (id: string) => navigate(proposalPath(id));
  const canWrite = can("proposals.write");
  if (list.error)
    return (
      <Section title={<T id="event-proposals.event-proposals-section.proposals">Proposals</T>}>
        <ErrorText message={list.error} />
      </Section>
    );
  if (!list.data) return <LoadingSkeleton />;
  return (
    <Section
      title={<T id="event-proposals.event-proposals-section.proposals">Proposals</T>}
      action={
        canWrite && (
          <Button variant="outline" onClick={() => setCreating(true)}>
            <Plus size={14} />
            <T id="event-proposals.event-proposals-section.new-proposal">New proposal</T>
          </Button>
        )
      }
    >
      {list.data.length ? (
        <ul className="proposal-list">
          {list.data.map((proposal) => (
            <ProposalRow
              key={proposal.id}
              proposal={proposal}
              onOpen={() => open(proposal.id)}
              onDeleted={() => { list.reload(); onEventChanged(); }}
            />
          ))}
        </ul>
      ) : (
        <p className="muted"><T id="event-proposals.event-proposals-section.no-proposals-yet">No proposals yet.</T></p>
      )}
      {list.data.filter((proposal) => proposal.currentVersion).map((proposal) => (
        <EventProposalPlan key={proposal.id} proposal={proposal} />
      ))}
      {contracts.data && contracts.data.length > 0 && <section><h3><T id="event-proposals.event-proposals-section.signed-contracts">Signed contracts</T></h3><ul>{contracts.data.map((contract) => <li key={contract.id}><T id="event-proposals.event-proposals-section.and" values={{ stamp: stamp(contract.signedAt), clientSigner: contract.clientSigner, salespersonSigner: contract.salespersonSigner }}>{"{stamp} · {clientSigner} and {salespersonSigner}"}</T></li>)}</ul></section>}
      {addendums.data && addendums.data.length > 0 && <section aria-label="Addendums"><h3><T id="event-proposals.event-proposals-section.addendums">Addendums</T></h3><ul>{addendums.data.map((addendum) => <li key={addendum.id}>{addendum.signedAt ? <T id="event-proposals.event-proposals-section.signed" values={{ stamp: stamp(addendum.signedAt) }}>{"Signed {stamp}"}</T> : <T id="event-proposals.event-proposals-section.open-sent" values={{ stamp: stamp(addendum.sentAt) }}>{"Open · sent {stamp}"}</T>} · <Link to={proposalPath(addendum.proposalId)}><T id="event-proposals.event-proposals-section.proposal-version" values={{ proposalVersionId: addendum.proposalVersionId }}>{"Proposal version {proposalVersionId}"}</T></Link><T id="event-proposals.event-proposals-section.change-log-entries" values={{ count: addendum.changeIds.length }}>{" · {count} change log entries "}</T>{can("addendums.record") && !addendum.signedAt && <SignAddendum eventId={event.id} addendumId={addendum.id} onSigned={() => addendums.reload()} />}</li>)}</ul></section>}
      {creating && (
        <ProposalForm
          heading={<T id="event-proposals.event-proposals-section.new-proposal">New proposal</T>}
          title={event.title}
          onClose={() => setCreating(false)}
          onSave={async (input) => {
            const created = await proposalsApi.create({
              eventId: event.id,
              ...input,
            });
            list.reload();
            setCreating(false);
            open(created.id);
          }}
        />
      )}
    </Section>
  );
}

function SignAddendum({ eventId, addendumId, onSigned }: { eventId: string; addendumId: string; onSigned: () => void }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState("");
  return <form onSubmit={async (event) => {
    event.preventDefault();
    try { setError(""); await proposalsApi.signAddendum(eventId, addendumId, new Date(`${date}T12:00:00Z`).toISOString()); onSigned(); }
    catch (cause) { setError((cause as Error).message); }
  }}><input aria-label="Addendum signed date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /><Button type="submit"><T id="event-proposals.sign-addendum.record-signed">Record signed</T></Button>{error && <p role="alert">{error}</p>}</form>;
}

function EventProposalPlan({ proposal }: { proposal: Proposal }) {
  const mapping = useResource(["proposal-mapping", proposal.id, proposal.currentVersion], () => proposalsApi.mapping(proposal.id));
  if (!mapping.data) return null;
  const plan = mapping.data;
  return <section className="event-proposal-plan" aria-label={`${proposal.title} plan`}>
    <h3><T id="event-proposals.event-proposal-plan.plan" values={{ title: proposal.title }}>{"{title} plan"}</T></h3>
    <div className="proposal-plan-grid">
      <div><strong><T id="event-proposals.event-proposal-plan.menu">Menu</T></strong><ul>{plan.lines.filter((line) => line.kind === "menu").map((line) => <li key={line.id}>{line.section && `${line.section}: `}{line.name}{line.quantity !== null && ` · ${line.quantity}`}{line.notes && ` · ${line.notes}`}</li>)}</ul></div>
      <div><strong><T id="event-proposals.event-proposal-plan.rentals-decor-and-services">Rentals, decor and services</T></strong><ul>{plan.lines.filter((line) => ["rental", "decor", "service"].includes(line.kind)).map((line) => <li key={line.id}>{line.name}{line.quantity !== null && ` · ${line.quantity}`}</li>)}</ul></div>
      <div><strong><T id="event-proposals.event-proposal-plan.staffing-slots">Staffing slots</T></strong><ul>{plan.staffing.map((line, index) => <li key={index}>{line.count} {line.position}</li>)}</ul></div>
      <div><strong><T id="event-proposals.event-proposal-plan.payment-schedule">Payment schedule</T></strong><ul>{plan.paymentSchedule.map((line, index) => <li key={index}>{line.value}</li>)}</ul></div>
    </div>
  </section>;
}

function ProposalRow({
  proposal,
  onOpen,
  onDeleted,
}: {
  proposal: Proposal;
  onOpen: () => void;
  onDeleted: () => void;
}) {
  return (
    // FLOW-369: no Open button; the row (or its title) opens the proposal.
    <li className="proposal-row proposal-row--openable" aria-label={proposal.title}
      {...rowOpenProps(onOpen)}>
      <FileText size={18} aria-hidden />
      <span className="proposal-row-title">
        <button type="button" className="table-link proposal-row-open" onClick={onOpen}><strong>{proposal.title}</strong></button>
        <small>
          {proposal.assignedSalesperson?.name || <T id="event-proposals.proposal-row.no-salesperson">No salesperson</T>} ·{" "}
          {proposal.currentVersion
            ? <T id="event-proposals.proposal-row.version" values={{ currentVersion: proposal.currentVersion }}>{"Version {currentVersion}"}</T>
            : <T id="event-proposals.proposal-row.no-version-yet">No version yet</T>}
        </small>
      </span>
      <StatusPill status={proposal.stage} />
      {/* FLOW-376 AC3: a generated draft not ready to send, in grey. */}
      {proposal.unfinished && <span className="badge proposal-file-unfinished"><T id="event-proposals.proposal-row.unfinished">Unfinished</T></span>}
      {proposal.approvalStatus && <span className="badge neutral">{proposal.approvalStatus === "pending" ? <T id="event-proposals.proposal-row.awaiting-approval">Awaiting approval</T> : proposal.approvalStatus === "approved" ? <T id="event-proposals.proposal-row.approved">Approved</T> : proposal.approvalStatus}</span>}
      {/* FLOW-400: the Admin and the record's salesperson. */}
      <DeleteProposalButton proposal={proposal} onDeleted={onDeleted} />
    </li>
  );
}

function ProposalForm({
  heading,
  title,
  notes = "",
  onClose,
  onSave,
}: {
  heading: ReactNode;
  title: string;
  notes?: string;
  onClose: () => void;
  onSave: (input: { title: string; notes: string }) => Promise<void>;
}) {
  const [draft, setDraft] = useState({ title, notes });
  const [error, setError] = useState("");
  return (
    <FormDrawer
      onClose={onClose}
      title={heading}
      description={<T id="event-proposals.proposal-form.the-proposal-itself-is-written">The proposal itself is written in Google Docs; Flowbase tracks its stages and versions.</T>}
      onSubmit={async () => {
        if (!draft.title.trim()) return setError("Title is required.");
        try {
          setError("");
          await onSave(draft);
        } catch (err) {
          setError((err as Error).message);
        }
      }}
      error={error}
      saveLabel={<T id="event-proposals.proposal-form.save-proposal">Save proposal</T>}
      cancelLabel={<T id="event-proposals.proposal-form.cancel">Cancel</T>}
    >
      <FormField label={<T id="event-proposals.proposal-form.title">Title *</T>}>
        <input
          value={draft.title}
          maxLength={200}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </FormField>
      <FormField label={<T id="event-proposals.proposal-form.notes">Notes</T>}>
        <textarea
          value={draft.notes}
          maxLength={5000}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </FormField>
    </FormDrawer>
  );
}

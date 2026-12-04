import { discardChanges } from "../../components/shared/dialog";
import { focusInvalidTime } from "../../components/shared/time-input";
import { useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Download, ExternalLink, FilePenLine, FilePlus2, Pencil, Upload } from "lucide-react";
import { formatBusinessDateTime } from "../../../shared/time";
import {
  manualProposalTargets,
  proposalStageLabels,
  proposalUploadRefusal,
  uploadableProposalStages,
  type ManualProposalTarget,
  type ProposalDetail,
  type ProposalStage,
} from "../../../shared/proposals";
import { pricedFromMapping } from "../../../shared/proposal-pricing";
import type { FlowEvent } from "../../../shared/core-records";
import type { PaymentMethod } from "../../../shared/payments";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { TrailBackLink } from "../../app/navigation-trail";
import { T, LabelT } from "../../app/copy";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { LayoutItem, LayoutRow } from "../../app/live-edit/layout-row";
import { usePageLayout } from "../../app/live-edit/layout-state";
import { FieldCard } from "../../app/live-edit/field-card";
import { recordFieldEditor, RecordEditing } from "../../app/live-edit/record-editing";
import {
  Button,
  ConfirmationDialog,
  ErrorText,
  FormField,
  InfoItem,
  LoadingSkeleton,
  PageHeader,
  UnsavedLeaveGuard,
} from "../../components/shared";
import { refreshCards } from "../../components/custom-card";
import { Dropdown } from "../../components/ui/Dropdown";
import { StatusPill } from "../../components/ui/status-pill";
import { ActiveProposalBadge, MakeActiveButton } from "./active-proposal";
import { RoundCheck } from "../../components/ui/round-check";
import { allPages, eventsApi, venuesApi } from "../../services/core";
import { leadsApi } from "../../services/leads";
import { proposalsApi, uploadProposalVersion } from "../../services/proposals";
import { uploadAttachment } from "../../services/attachments";
import { useUploadError } from "../common/upload-error";
import { GenerateBeoButton } from "../beo/generate-from-proposal";
import { countOf, draftOf, type EventDraft } from "../events/event-form";
import { ClosingConfirm } from "../events/unsent-check";
import { saveBlob } from "../documents/export/download";
import { DeleteProposalButton } from "./delete-proposal";
import { ProposalDownloadMenu } from "./proposal-download";
import { ProposalReview } from "./proposal-review";
import { ProposalPdfView, useProposalPdf } from "./proposal-pdf-view";
import {
  EventDetailsEditor,
  PricedLinesEditor,
  lineDraftsOf,
  percentDraftsOf,
  percentRowsOf,
  pricedLinesOf,
  type LineDraft,
  type PercentDraft,
} from "./proposal-edit-fields";
import "../events/event-proposals.css";
import "./proposal-page.css";

// FLOW-419: a proposal's own page (/proposals/:id), replacing the drawer on the
// event page. The current version shows as a scrollable PDF; the toolbar holds
// Open, Edit, Upload New Version, Download and Delete. Everything the drawer
// showed besides the document (stage, approval, sending, booking, addendums,
// versions, review, Generate BEO, history) follows below.
// FLOW-420: Edit shows the proposal as fields: its own title and notes, the
// record's details (synced: they write the lead/event) and priced line items
// whose totals calculate as they are typed. Save makes a new version from the
// proposal template.

const stamp = formatBusinessDateTime;
const kilobytes = (size: number) => `${Math.max(1, Math.round(size / 1024))} KB`;

function StageText({ stage }: { stage: string }) {
  const label = proposalStageLabels[stage as ProposalStage];
  return label ? <LabelT id="labels.proposal-stage" value={stage}>{label}</LabelT> : <>{stage}</>;
}

// What Edit mode holds until Save or Cancel.
type EditDraft = {
  facts: { title: string; notes: string };
  event: EventDraft | null;
  lines: LineDraft[];
  percentRows: PercentDraft[];
};
const eventDraftOf = (event: FlowEvent): EventDraft => ({ ...draftOf(event), assignedSalespersonId: event.assignedSalespersonId });

export function ProposalPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { can } = usePermissions();
  const canWrite = can("proposals.write");
  const detail = useResource(["proposal", id], () => proposalsApi.get(id), {
    // Download links expire; renew them before they do.
    expiresAt: (data) => data.urlsExpireAt,
  });
  const eventId = detail.data?.eventId ?? "";
  const event = useResource(["event", eventId], () => eventsApi.get(eventId), { enabled: Boolean(eventId) });
  const eventTitle = event.data?.title ?? detail.data?.title ?? "Proposal";
  const currentVersion = detail.data?.versions.find((version) => version.current);
  const pdf = useProposalPdf(eventTitle, currentVersion);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const uploadError = useUploadError();
  const fileInput = useRef<HTMLInputElement>(null);
  // Edit mode (FLOW-420).
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [base, setBase] = useState<EditDraft | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [editError, setEditError] = useState("");
  const editing = draft !== null;
  const venues = useResource(["venues", "all"], () => allPages((cursor) => venuesApi.list({}, cursor)), { reference: true, enabled: editing });
  const owners = useResource(["lead-owners"], leadsApi.owners, { enabled: editing });
  // A different proposal (same page component) leaves Edit mode.
  const [draftFor, setDraftFor] = useState(id);
  // FLOW-481: the toolbar's Delete is a row item, so the Admin can recolor, move or hide it.
  const toolbarLayout = usePageLayout("proposals.detail", [], null);
  if (draftFor !== id) {
    setDraftFor(id);
    setDraft(null);
    setBase(null);
    setEditError("");
  }

  const run = async (change: () => Promise<ProposalDetail>) => {
    setError("");
    setBusy(true);
    try {
      detail.replace(await change());
      event.reload();
      return true;
    } catch (cause) {
      setError(uploadError(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const back = <TrailBackLink to={eventId ? `/events/${eventId}` : "/proposals"}><T id="proposal-page.back">← Back</T></TrailBackLink>;
  if (detail.error) return <>{back}<ErrorText message={detail.error} /></>;
  // FLOW-450: then the PDF view's own indicator, until its pages are drawn.
  if (!detail.data) return <LoadingSkeleton label={<T id="proposal-page.loading">Loading proposal…</T>} />;
  const p = detail.data;
  const mayUpload = (uploadableProposalStages as readonly ProposalStage[]).includes(p.stage);

  const startEditing = async () => {
    setEditError("");
    try {
      // The record's details as they are now (AC1: they follow the event).
      const [current, mapping] = await Promise.all([
        eventsApi.get(p.eventId),
        p.pricing ? Promise.resolve(null) : proposalsApi.mapping(p.id).then((found) => found ?? proposalsApi.previousMapping(p.id)).catch(() => null),
      ]);
      const next: EditDraft = {
        facts: { title: p.title, notes: p.notes },
        event: eventDraftOf(current),
        lines: lineDraftsOf(p.pricing?.lines ?? pricedFromMapping(mapping?.lines ?? [])),
        percentRows: percentDraftsOf(p.pricing?.percentRows ?? []),
      };
      event.replace(current);
      setBase(next);
      setDraft(next);
    } catch (cause) {
      setEditError((cause as Error).message);
    }
  };
  const changed = (key: keyof EditDraft) => Boolean(draft && base && JSON.stringify(draft[key]) !== JSON.stringify(base[key]));
  const dirty = editing && (changed("facts") || changed("event") || changed("lines") || changed("percentRows"));
  const cancelEditing = async () => {
    if (dirty && !(await discardChanges())) return;
    setDraft(null);
    setBase(null);
    setEditError("");
  };
  const save = async (replaceConfirmed: boolean) => {
    if (focusInvalidTime()) return;
    if (!draft || !base) return;
    // A change to the record's details or the priced lines makes a new version;
    // the proposal's own title and notes alone don't.
    const newVersion = changed("event") || changed("lines") || changed("percentRows");
    if (!draft.facts.title.trim()) return setEditError("Title is required.");
    const priced = pricedLinesOf(draft.lines);
    if (priced.error) return setEditError(priced.error);
    const percents = percentRowsOf(draft.percentRows);
    if (percents.error) return setEditError(percents.error);
    if (draft.event && (!draft.event.title.trim() || !draft.event.date || !draft.event.startTime))
      return setEditError("The event's name, date and start time are required.");
    // AC4: refused before anything is saved.
    if (newVersion && !mayUpload) return setEditError(proposalUploadRefusal(p.stage));
    // Q1 C: an uploaded or hand-edited version is replaced only once confirmed.
    if (newVersion && p.currentVersion && !p.currentGenerated && !replaceConfirmed) return setConfirmReplace(true);
    setBusy(true);
    setEditError("");
    try {
      if (changed("facts")) detail.replace(await proposalsApi.update(p.id, { title: draft.facts.title.trim(), notes: draft.facts.notes }));
      if (changed("event") && draft.event && event.data) {
        const saved = await eventsApi.update(p.eventId, {
          ...draft.event,
          clientId: draft.event.clientId || null,
          guestCount: countOf(draft.event.guestCount),
          servingsCount: countOf(draft.event.servingsCount),
          updatedAt: event.data.updatedAt,
        });
        event.replace(saved);
      }
      if (newVersion)
        detail.replace(await proposalsApi.generate(p.id, { lines: priced.lines, percentRows: percents.rows, confirmReplace: replaceConfirmed }));
      else detail.reload();
      setDraft(null);
      setBase(null);
      // The page's "This record" cards show the saved values (as useRecordEdit does).
      void refreshCards();
    } catch (cause) {
      setEditError(uploadError(cause));
    } finally {
      setBusy(false);
    }
  };

  const leave = () => {
    // Back to where the person came from, else the record.
    const fromInside = (location.state as { navigationTrail?: unknown[] } | null)?.navigationTrail?.length;
    if (fromInside || window.history.length > 1) navigate(-1);
    else navigate(`/events/${p.eventId}`, { replace: true });
  };

  const inputs: Partial<Record<string, ReactNode | null>> = draft
    ? {
        title: <input aria-label="Title" value={draft.facts.title} maxLength={200} onChange={(e) => setDraft({ ...draft, facts: { ...draft.facts, title: e.target.value } })} />,
        notes: <textarea aria-label="Notes" value={draft.facts.notes} maxLength={5000} onChange={(e) => setDraft({ ...draft, facts: { ...draft.facts, notes: e.target.value } })} />,
      }
    : {};
  const editor = draft ? recordFieldEditor({ source: "proposals", inputs }) : null;

  const toolbar = (
    <div className="proposal-toolbar" role="toolbar" aria-label="Proposal actions">
      <div className="proposal-toolbar__start">
        {editing ? (
          <>
            <Button onClick={() => void save(false)} disabled={busy || !dirty}>
              <T id="proposal-page.toolbar.save">Save</T>
            </Button>
            <Button variant="outline" onClick={cancelEditing} disabled={busy}>
              <T id="proposal-page.toolbar.cancel">Cancel</T>
            </Button>
          </>
        ) : (
          <>
            {pdf.pdf ? (
              <Button variant="outline" size="icon" asChild>
                <a href={pdf.pdf.url} target="_blank" rel="noreferrer" aria-label="Open the PDF in a new tab" title="Open the PDF in a new tab">
                  <ExternalLink size={16} aria-hidden />
                </a>
              </Button>
            ) : (
              <Button variant="outline" size="icon" disabled aria-label="Open the PDF in a new tab"><ExternalLink size={16} aria-hidden /></Button>
            )}
            {canWrite && (
              <Button variant="outline" onClick={() => void startEditing()} disabled={busy}>
                <Pencil size={14} aria-hidden /><T id="proposal-page.toolbar.edit">Edit</T>
              </Button>
            )}
            {canWrite && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => {
                  if (!mayUpload) return setError(proposalUploadRefusal(p.stage));
                  fileInput.current?.click();
                }}>
                  <Upload size={14} aria-hidden /><T id="proposal-page.toolbar.upload">Upload New Version</T>
                </Button>
                <input ref={fileInput} type="file" multiple hidden aria-label="Upload version (.docx or PDF)"
                  accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    e.target.value = "";
                    if (files.length) void run(() => uploadProposalVersion(p.id, files));
                  }} />
              </>
            )}
            {currentVersion && (
              <Button variant="outline" disabled={!pdf.pdf} onClick={() => pdf.pdf && saveBlob(pdf.pdf.blob, pdf.pdf.fileName)}>
                <Download size={14} aria-hidden /><T id="proposal-page.toolbar.download">Download</T>
              </Button>
            )}
            {/* FLOW-420: the document editor (FLOW-401) for wording changes;
                FLOW-517: the structured editor for a version made from a template. */}
            {canWrite && mayUpload && (currentVersion?.docx || currentVersion?.structured) && (
              <Button variant="ghost" asChild>
                <Link to={`/proposals/${p.id}/edit`}><FilePenLine size={14} aria-hidden /><T id="event-proposals.proposal-drawer.edit-document">Edit document</T></Link>
              </Button>
            )}
            {/* FLOW-517: a new structured version from the default template. */}
            {canWrite && mayUpload && (
              <Button variant="ghost" asChild>
                <Link to={`/proposals/${p.id}/edit?new=template`}><FilePlus2 size={14} aria-hidden /><T id="proposal-page.toolbar.new-from-template">New from template</T></Link>
              </Button>
            )}
          </>
        )}
      </div>
      {!editing && (
        <div className="proposal-toolbar__end">
          {/* FLOW-400: the Admin and the record's salesperson. */}
          <LayoutRow layout={toolbarLayout} rowKey="proposal-toolbar.end">
            <LayoutItem id="proposals.delete" name="Delete proposal"><DeleteProposalButton proposal={p} onDeleted={leave} /></LayoutItem>
          </LayoutRow>
        </div>
      )}
    </div>
  );

  return (
    <>
      {back}
      <PageHeader pageKey="proposals.detail"
        title={p.title}
        subtitle={<T id="event-proposals.proposal-drawer.stages-after-revisions-are-set">Stages after Revisions are set by uploading, approving, sending and booking the proposal.</T>}>
        {/* FLOW-443: the event's Active proposal, or the action to make it so. */}
        {p.active && <LayoutItem id="proposal-page.active" name="Active"><ActiveProposalBadge /></LayoutItem>}
        <LayoutItem id="proposal-page.stage" name="Stage"><StatusPill status={p.stage} /></LayoutItem>
        {p.unfinished && <span className="badge proposal-file-unfinished"><T id="event-proposals.proposal-row.unfinished">Unfinished</T></span>}
        <LayoutItem id="proposal-page.make-active" name="Make active"><MakeActiveButton header proposal={p} onChanged={() => { detail.reload(); event.reload(); }} /></LayoutItem>
        {p.approvalStatus && <span className="badge neutral">{p.approvalStatus === "pending" ? <T id="event-proposals.proposal-row.awaiting-approval">Awaiting approval</T> : p.approvalStatus === "approved" ? <T id="event-proposals.proposal-row.approved">Approved</T> : p.approvalStatus}</span>}
      </PageHeader>
      {event.data && (
        <p className="proposal-page-event">
          <T id="proposal-page.for-event">For</T>{" "}<Link to={`/events/${p.eventId}`}>{event.data.title}</Link>
        </p>
      )}
      {toolbar}
      <ErrorText message={error} />
      <ErrorText message={editError} />
      {confirmReplace && (
        <ConfirmationDialog open onClose={() => setConfirmReplace(false)}
          title={<T id="proposal-page.replace.title">Replace the current wording?</T>}
          confirmLabel={<T id="proposal-page.replace.confirm">Save new version</T>}
          onConfirm={async () => { setConfirmReplace(false); await save(true); }}>
          <T id="proposal-page.replace.body">The current version was uploaded or edited by hand. Saving makes a new version from the proposal template, so that wording is kept only in the earlier versions.</T>
        </ConfirmationDialog>
      )}
      {editing && <UnsavedLeaveGuard dirty={dirty} />}
      <RecordEditing source="proposals" editor={editor}>
        <PageGrid pageKey="proposals.detail" record={{ source: "proposals", id: p.id, row: p as unknown as Record<string, unknown> }}>
          <Block id="document" name="Document" w={12} h={30}>
            {editing && draft ? (
              <div className="proposal-edit-fields">
                {draft.event && event.data ? (
                  <EventDetailsEditor event={event.data} draft={draft.event}
                    onChange={(next) => setDraft({ ...draft, event: next })}
                    venues={venues.data ?? []} owners={owners.data ?? []} />
                ) : <LoadingSkeleton />}
                <PricedLinesEditor lines={draft.lines} percentRows={draft.percentRows}
                  onChange={(lines) => setDraft({ ...draft, lines })}
                  onChangePercentRows={(percentRows) => setDraft({ ...draft, percentRows })} />
              </div>
            ) : currentVersion ? (
              <ProposalPdfView pdf={pdf.pdf} error={pdf.error} loading={pdf.loading} />
            ) : (
              <p className="muted"><T id="proposal-page.no-pdf-yet">Upload a version to see its PDF here.</T></p>
            )}
          </Block>
          <Block id="proposal-facts" name="Proposal details" w={12} h={6}>
            <FieldCard cardKey="proposal-facts" source="proposals" row={p as unknown as Record<string, unknown>}
              title={<T id="event-proposals.proposal-drawer.proposal-details">Proposal details</T>}
              fields={["title", "stage", "assignedSalesperson", "currentVersion", "notes"]}>
              <div className="info-grid">
                {draft && (
                  <InfoItem label={<T id="event-proposals.proposal-form.title">Title *</T>} editing input={inputs.title ?? undefined}>{p.title}</InfoItem>
                )}
                <div>
                  <small><T id="event-proposals.proposal-drawer.stage">Stage</T></small>
                  <strong><LabelT id="labels.proposal-stage" value={p.stage}>{proposalStageLabels[p.stage]}</LabelT></strong>
                </div>
                <div>
                  <small><T id="event-proposals.proposal-drawer.salesperson">Salesperson</T></small>
                  <strong>{p.assignedSalesperson?.name || "—"}</strong>
                </div>
                <div>
                  <small><T id="event-proposals.proposal-drawer.current-version">Current version</T></small>
                  <strong>
                    {p.currentVersion ? <T id="event-proposals.proposal-drawer.version" values={{ currentVersion: p.currentVersion }}>{"Version {currentVersion}"}</T> : <T id="event-proposals.proposal-drawer.none-yet">None yet</T>}
                  </strong>
                </div>
                <InfoItem wide label={<T id="event-proposals.proposal-drawer.notes">Notes</T>} editing={Boolean(draft)} input={inputs.notes ?? undefined}>{p.notes || "—"}</InfoItem>
              </div>
            </FieldCard>
          </Block>
          <Block id="workflow" name="Stage and booking" w={12} h={10}>
            <ProposalWorkflow proposal={p} canWrite={canWrite} busy={busy} run={run}
              onChanged={() => { detail.reload(); event.reload(); }} setError={setError} />
          </Block>
          <Block id="versions" name="Versions" w={12} h={8}>
            <h3 className="spaced">
              <Upload size={14} aria-hidden /><T id="event-proposals.proposal-drawer.versions">{" Versions"}</T>
            </h3>
            {p.versions.length ? (
              <ul className="proposal-versions" aria-label="Versions">
                {p.versions.map((version) => (
                  <li key={version.id}>
                    <strong>
                      <T id="event-proposals.proposal-drawer.version-3" values={{ number: version.number }}>{"Version {number}"}</T>
                      {version.current && <T id="event-proposals.proposal-drawer.current">{" (current)"}</T>}
                    </strong>
                    {version.docx && <><a href={version.docx.url} target="_blank" rel="noreferrer">{version.docx.fileName}</a>
                    <small>{kilobytes(version.docx.size)}</small></>}
                    {version.pdf && <a href={version.pdf.url} target="_blank" rel="noreferrer">{version.pdf.fileName}</a>}
                    <small>{version.uploadedBy?.name || <T id="event-proposals.proposal-drawer.someone">Someone</T>} · {stamp(version.uploadedAt)}</small>
                    {version.sentAt && <small><T id="event-proposals.proposal-drawer.sent-by" values={{ stamp: stamp(version.sentAt), sentMethod: version.sentMethod }}>{"Sent {stamp} by {sentMethod}"}</T></small>}
                    {/* FLOW-402: Word or PDF of this version. */}
                    <ProposalDownloadMenu eventTitle={eventTitle} title={p.title} version={version} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted"><T id="event-proposals.proposal-drawer.no-versions-uploaded-yet">No versions uploaded yet.</T></p>
            )}
          </Block>
          <Block id="review" name="Review" w={12} h={12}>
            {currentVersion ? (
              <div id={`proposal-review-${p.id}`}>
                <ProposalReview key={currentVersion.id} id={p.id} version={currentVersion}
                  canWrite={canWrite && Boolean(p.currentVersion) && p.approval?.status !== "approved"}
                  guestCount={event.data?.guestCount ?? null}
                  onSubmitted={() => detail.reload()} />
              </div>
            ) : null}
          </Block>
          <Block id="history" name="Stage history" w={12} h={6}>
            <h3 className="spaced"><T id="event-proposals.proposal-drawer.stage-history">Stage history</T></h3>
            <ul className="proposal-history" aria-label="Stage history">
              {p.history.map((change) => (
                <li key={change.id}>
                  <strong>
                    {change.from
                      ? <><StageText stage={change.from} /> → <StageText stage={change.to} /></>
                      : <T id="event-proposals.proposal-drawer.created-in" values={{ proposalStageLabels: <StageText stage={change.to} /> }}>{"Created in {proposalStageLabels}"}</T>}
                  </strong>
                  <small>
                    {change.actor?.name || <T id="event-proposals.proposal-drawer.system">System</T>} · {stamp(change.at)}
                    {change.reason && ` · ${change.reason}`}
                  </small>
                </li>
              ))}
            </ul>
          </Block>
        </PageGrid>
      </RecordEditing>
    </>
  );
}

// The drawer's stage, approval, sending, booking and addendum controls, as they
// were (FLOW-122/123/126, FLOW-337); a move to Closing asks for the payment
// method (FLOW-418 AC5).
function ProposalWorkflow({
  proposal: p,
  canWrite,
  busy,
  run,
  onChanged,
  setError,
}: {
  proposal: ProposalDetail;
  canWrite: boolean;
  busy: boolean;
  run: (change: () => Promise<ProposalDetail>) => Promise<boolean>;
  onChanged: () => void;
  setError: (message: string) => void;
}) {
  const uploadError = useUploadError();
  const [losing, setLosing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);
  const [sentAt, setSentAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [sentMethod, setSentMethod] = useState<"email" | "google_docs" | "other">("email");
  const [contractDate, setContractDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [clientSigner, setClientSigner] = useState("");
  const [salespersonSigner, setSalespersonSigner] = useState("");
  const [cardOnFile, setCardOnFile] = useState(false);
  const [cardLast4, setCardLast4] = useState("");
  const [contractFile, setContractFile] = useState<File | null>(null);
  const [noFullCard, setNoFullCard] = useState(false);
  const [addendumDate, setAddendumDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [addendumChanges, setAddendumChanges] = useState<string[]>([]);
  const [newAddendum, setNewAddendum] = useState(false);
  const targets = manualProposalTargets(p.stage);
  const currentVersion = p.versions.find((version) => version.current);
  const disabled = busy || working;
  const moveTo = (stage: ManualProposalTarget, paymentMethod?: PaymentMethod | null) =>
    run(() => proposalsApi.changeStage(p.id, { stage, reason: "", paymentMethod }));
  return (
    <div className="proposal-detail">
      {p.stage === "lost" && (
        <p className="demo-callout"><T id="event-proposals.proposal-drawer.lost" values={{ lostReason: p.lostReason }}>{"Lost: {lostReason}"}</T></p>
      )}
      {/* FLOW-337: at Closing or Closed; an unreviewed version goes to its review first. */}
      <GenerateBeoButton proposal={p}
        onNeedsReview={() => document.getElementById(`proposal-review-${p.id}`)?.scrollIntoView({ block: "start" })} />
      {p.approval && <p><T id="event-proposals.proposal-drawer.current-version-approval" values={{ status: p.approval.status }}>{"Current version approval: {status}"}</T></p>}
      {p.sentAt && <p><T id="event-proposals.proposal-drawer.sent-by" values={{ stamp: stamp(p.sentAt), sentMethod: p.sentMethod }}>{"Sent {stamp} by {sentMethod}"}</T></p>}
      {p.changeLog.length > 0 && <section aria-label="Proposal change log"><h3><T id="event-proposals.proposal-drawer.change-log">Change log</T></h3><ul>{p.changeLog.map((change) => <li key={change.id}><T id="event-proposals.proposal-drawer.version-2">{"Version "}</T>{p.versions.find((version) => version.id === change.versionId)?.number}: {change.path}: {JSON.stringify(change.oldValue)} → {JSON.stringify(change.newValue)} · {change.actor?.name || <T id="event-proposals.proposal-drawer.someone">Someone</T>} · {stamp(change.at)}</li>)}</ul></section>}
      {canWrite && !p.sentAt && p.approval?.status === "approved" && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => proposalsApi.recordSent(p.id, { sentAt: new Date(`${sentAt}T12:00:00`).toISOString(), method: sentMethod })); }}>
          <FormField label={<T id="event-proposals.proposal-drawer.sent-date">Sent date</T>}><input type="date" required value={sentAt} onChange={(e) => setSentAt(e.target.value)} /></FormField>
          <FormField label={<T id="event-proposals.proposal-drawer.method">Method</T>}><Dropdown value={sentMethod} onChange={(e) => setSentMethod(e.target.value as typeof sentMethod)}><option value="email">Email</option><option value="google_docs">Google Docs</option><option value="other">Other</option></Dropdown></FormField>
          <Button type="submit" disabled={disabled}><T id="event-proposals.proposal-drawer.record-as-sent">Record as sent</T></Button>
        </form>
      )}
      {canWrite && p.sentAt && p.stage !== "closed" && <form onSubmit={async (e) => {
        e.preventDefault();
        if (contractFile && !noFullCard) return setError("Confirm the PDF shows no full card number.");
        if (cardLast4 && !/^\d{4}$/.test(cardLast4)) return setError("Enter exactly four digits.");
        setError(""); setWorking(true);
        try {
          const attachment = contractFile ? await uploadAttachment(contractFile, { recordType: "event", recordId: p.eventId, group: "contract" }) : null;
          await proposalsApi.recordContract(p.id, {
            signedAt: new Date(`${contractDate}T12:00:00Z`).toISOString(), clientSigner, salespersonSigner,
            cardOnFile, cardLast4: cardLast4 || null, attachmentId: attachment?.id ?? null,
            noFullCardNumberConfirmed: noFullCard,
          });
          onChanged();
        } catch (cause) { setError(uploadError(cause)); }
        finally { setWorking(false); }
      }}><h3><T id="event-proposals.proposal-drawer.record-signed-contract">Record signed contract</T></h3>
        <FormField label={<T id="event-proposals.proposal-drawer.client-signed-date">Client signed date</T>}><input type="date" required value={contractDate} onChange={(e) => setContractDate(e.target.value)} /></FormField>
        <FormField label={<T id="event-proposals.proposal-drawer.client-signer">Client signer</T>}><input required value={clientSigner} onChange={(e) => setClientSigner(e.target.value)} /></FormField>
        <FormField label={<T id="event-proposals.proposal-drawer.salesperson-signer">Salesperson signer</T>}><input required value={salespersonSigner} onChange={(e) => setSalespersonSigner(e.target.value)} /></FormField>
        <label><RoundCheck checked={cardOnFile} onChange={(e) => { setCardOnFile(e.target.checked); if (!e.target.checked) setCardLast4(""); }} /><T id="event-proposals.proposal-drawer.card-on-file">{" Card on file"}</T></label>
        {cardOnFile && <FormField label={<T id="event-proposals.proposal-drawer.card-last-4">Card last 4</T>}><input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={cardLast4} onChange={(e) => setCardLast4(e.target.value)} /></FormField>}
        <FormField label={<T id="event-proposals.proposal-drawer.signed-contract-pdf-optional">Signed contract PDF (optional)</T>}><input type="file" accept=".pdf,application/pdf" onChange={(e) => setContractFile(e.target.files?.[0] ?? null)} /></FormField>
        {contractFile && <label><RoundCheck checked={noFullCard} onChange={(e) => setNoFullCard(e.target.checked)} /><T id="event-proposals.proposal-drawer.i-confirm-the-pdf-shows">{" I confirm the PDF shows no full card number"}</T></label>}
        <Button type="submit" disabled={disabled || Boolean(contractFile && !noFullCard)}><T id="event-proposals.proposal-drawer.record-booking">Record booking</T></Button>
      </form>}
      {canWrite && p.approval?.status === "approved" && p.sentAt && p.currentVersion && p.changeLog.some((change) => change.versionId === currentVersion?.id) && <section><h3><T id="event-proposals.proposal-drawer.addendum">Addendum</T></h3>
        <Button variant="outline" onClick={() => setNewAddendum(!newAddendum)}><T id="event-proposals.proposal-drawer.record-addendum-sent">Record addendum sent</T></Button>
        {newAddendum && <form onSubmit={async (e) => {
          e.preventDefault(); setError(""); setWorking(true);
          try { await proposalsApi.recordAddendum(p.eventId, { proposalVersionId: currentVersion!.id, changeIds: addendumChanges, sentAt: new Date(`${addendumDate}T12:00:00Z`).toISOString() }); setNewAddendum(false); onChanged(); }
          catch (cause) { setError((cause as Error).message); }
          finally { setWorking(false); }
        }}><FormField label={<T id="event-proposals.proposal-drawer.sent-date">Sent date</T>}><input type="date" required value={addendumDate} onChange={(e) => setAddendumDate(e.target.value)} /></FormField>
          {p.changeLog.filter((change) => change.versionId === currentVersion?.id).map((change) => <label key={change.id}><RoundCheck checked={addendumChanges.includes(change.id)} onChange={(e) => setAddendumChanges(e.target.checked ? [...addendumChanges, change.id] : addendumChanges.filter((id) => id !== change.id))} /> {change.path}: {JSON.stringify(change.oldValue)} → {JSON.stringify(change.newValue)}</label>)}
          <Button type="submit" disabled={disabled || !addendumChanges.length}><T id="event-proposals.proposal-drawer.save-addendum">Save addendum</T></Button>
        </form>}
      </section>}
      {canWrite && targets.length > 0 && (
        <div className="proposal-actions">
          <FormField label={<T id="event-proposals.proposal-drawer.move-to-stage">Move to stage</T>}>
            <Dropdown
              value=""
              disabled={disabled}
              onChange={(e) => {
                const stage = e.target.value as ManualProposalTarget | "";
                if (!stage) return;
                if (stage === "lost") return setLosing(true);
                // FLOW-418 AC5: Closing asks for an optional payment method.
                if (stage === "closing") return setClosing(true);
                void moveTo(stage);
              }}
            >
              <option value="">Choose a stage…</option>
              {targets.map((stage) => (
                <option key={stage} value={stage}>{proposalStageLabels[stage]}</option>
              ))}
            </Dropdown>
          </FormField>
        </div>
      )}
      {closing && (
        <ClosingConfirm onCancel={() => setClosing(false)}
          onConfirm={(paymentMethod) => { setClosing(false); void moveTo("closing", paymentMethod); }} />
      )}
      {losing && (
        <form
          className="proposal-lost"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason.trim()) return setError("Enter why the proposal was lost.");
            if (await run(() => proposalsApi.changeStage(p.id, { stage: "lost", reason }))) {
              setLosing(false);
              setReason("");
            }
          }}
        >
          <p className="demo-callout">
            <T id="event-proposals.proposal-drawer.marking-this-proposal-lost-is">Marking this proposal Lost is final. If the event has no other open or signed proposal, the event moves to Lost too.</T>
          </p>
          <FormField label={<T id="event-proposals.proposal-drawer.why-was-it-lost">Why was it lost? *</T>}>
            <textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <div className="form-actions">
            <Button variant="outline" type="button" onClick={() => setLosing(false)}>
              <T id="event-proposals.proposal-drawer.cancel">Cancel</T>
            </Button>
            <Button variant="destructive" disabled={disabled}>
              <T id="event-proposals.proposal-drawer.mark-lost">Mark lost</T>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

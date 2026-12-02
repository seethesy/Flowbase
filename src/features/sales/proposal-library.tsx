import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, LayoutGrid, List } from "lucide-react";
import { Dropdown } from "../../components/ui/Dropdown";
import { Button, EmptyState, FilterBar, LoadingSkeleton, PageHeader, SearchInput, ErrorText } from "../../components/shared";
import { useResource } from "../../app/useResource";
import { usePermissions } from "../../app/permissions";
import { Plural, T, useCopy } from "../../app/copy";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { proposalsApi } from "../../services/proposals";
import { proposalPath, type ProposalLibraryFile } from "../../../shared/proposals";
import { NewProposalButton } from "./new-proposal";
import { GenerateBeoButton } from "../beo/generate-from-proposal";
import { DeleteProposalButton } from "./delete-proposal";
import "./proposal-library.css";
import { LayoutItem } from "../../app/live-edit/layout-row";

// The Proposals library (FLOW-276): every proposal (FLOW-360) with its latest
// uploaded version's files, as a list or a grid; one with no upload yet shows
// "No file yet" and opens on its event. No event details beyond its name. A
// proposal is renamed on its event page; New proposal adds one (FLOW-336).
type View = "list" | "grid";
const viewKey = (userId: string | undefined) => `flowbase.proposals.view.${userId ?? "anonymous"}`;
// Browser storage can be missing or blocked; the list view is the fallback.
const readView = (userId: string | undefined): View => {
  try { return localStorage.getItem(viewKey(userId)) === "grid" ? "grid" : "list"; }
  catch { return "list"; }
};
const writeView = (userId: string | undefined, view: View) => {
  try { localStorage.setItem(viewKey(userId), view); } catch { /* not remembered */ }
};
const uploadedOn = (row: ProposalLibraryFile) => (row.uploadedAt ? new Date(row.uploadedAt).toLocaleDateString() : "—");

function Labels({ row }: { row: ProposalLibraryFile }) {
  return <span className="proposal-file-labels">
    {row.approved && <span className="badge success"><T id="proposals.library.approved">Approved</T></span>}
    {row.final && <span className="badge proposal-file-final"><T id="proposals.library.final">Final</T></span>}
    {/* FLOW-377: a generated draft that isn't ready to send. */}
    {row.unfinished && <span className="badge proposal-file-unfinished"><T id="proposals.library.unfinished">Unfinished</T></span>}
  </span>;
}

// FLOW-377: an event should have one proposal; the warning opens the proposal's
// page (FLOW-419), which links its event, so the extra one can be removed.
function DuplicateWarning({ row }: { row: ProposalLibraryFile }) {
  if (row.eventProposalCount < 2) return null;
  return <Link className="proposal-file-duplicate warning-message"
    to={proposalPath(row.proposalId)}>
    <T id="proposals.library.duplicate-warning" values={{ count: row.eventProposalCount }}>{"This event has {count} proposals, it should only have one"}</T>
  </Link>;
}

function FileLinks({ row }: { row: ProposalLibraryFile }) {
  if (!row.docx) return <span className="proposal-file-links muted"><T id="proposals.library.no-file-yet">No file yet</T></span>;
  return <span className="proposal-file-links">
    <a href={row.docx.url} target="_blank" rel="noreferrer" download={row.docx.fileName}
      aria-label={`Download ${row.title} (DOCX)`}><T id="proposals.library.docx">DOCX</T></a>
    {row.pdf && <a href={row.pdf.url} target="_blank" rel="noreferrer"
      aria-label={`Open ${row.title} (PDF)`}><T id="proposals.library.pdf">PDF</T></a>}
  </span>;
}

// FLOW-337: at Closing or Closed. An unreviewed version opens on its event, where
// the review is (A1).
function GenerateBeo({ row }: { row: ProposalLibraryFile }) {
  const navigate = useNavigate();
  // Nothing to generate from before a version is uploaded (FLOW-360).
  if (!row.versionId) return null;
  return <GenerateBeoButton proposal={{ id: row.proposalId, eventId: row.event.id, stage: row.stage }}
    onNeedsReview={() => navigate(proposalPath(row.proposalId))} />;
}

// FLOW-400: a row action for the Admin and the record's salesperson.
const DeleteProposal = ({ row, onDeleted }: { row: ProposalLibraryFile; onDeleted: () => void }) =>
  <DeleteProposalButton proposal={{ id: row.proposalId, title: row.title, canDelete: row.canDelete }} onDeleted={onDeleted} />;

const EventLink = ({ row }: { row: ProposalLibraryFile }) =>
  <Link className="proposal-file-event" to={proposalPath(row.proposalId)}>{row.event.name}</Link>;

export function ProposalLibrary() {
  const searchPlaceholder = useCopy("proposals.library.search.placeholder", "Search files…");
  const { actor } = usePermissions();
  const files = useResource(["proposals", "files"], proposalsApi.files);
  // FLOW-376 AC4: with no proposal template, new proposals aren't drafted; the
  // Admin is asked to upload one.
  const isAdmin = actor?.role === "admin";
  const template = useResource(["proposals", "template"], proposalsApi.templateStatus, { enabled: isAdmin });
  const [view, setView] = useState<View>(() => readView(actor?.userId));
  const [search, setSearch] = useState("");
  const [uploaded, setUploaded] = useState("");
  const choose = (next: View) => { setView(next); writeView(actor?.userId, next); };
  if (files.error) return <ErrorText message={files.error} />;
  const all = files.data ?? [];
  const term = search.trim().toLowerCase();
  // FLOW-377: events with more than one proposal, counted once each.
  const duplicateEvents = new Set(all.filter((row) => row.eventProposalCount > 1).map((row) => row.event.id)).size;
  const rows = all.filter((row) =>
    (!term || `${row.title} ${row.docx?.fileName ?? ""} ${row.pdf?.fileName ?? ""}`.toLowerCase().includes(term)) &&
    (!uploaded || (row.uploadedAt !== null && Date.parse(row.uploadedAt) >= Date.now() - Number(uploaded) * 86_400_000)));
  return <>
    <PageHeader title={<T id="proposals.library.title">Proposals</T>}
      subtitle={<T id="proposals.library.every-proposal">Every proposal, with its latest file.</T>}>
      <LayoutItem id="proposal-library.new-proposal" name="New proposal"><NewProposalButton onCreated={() => files.reload()} /></LayoutItem>
      <div className="proposal-view-toggle" role="group" aria-label="View">
        <Button variant={view === "list" ? "default" : "outline"} aria-pressed={view === "list"} onClick={() => choose("list")}>
          <List size={16} /><T id="proposals.library.list-view">List</T>
        </Button>
        <Button variant={view === "grid" ? "default" : "outline"} aria-pressed={view === "grid"} onClick={() => choose("grid")}>
          <LayoutGrid size={16} /><T id="proposals.library.grid-view">Grid</T>
        </Button>
      </div>
    </PageHeader>
    <PageGrid pageKey="proposals.library">
    <Block id="filters" name="Filters" h={3}>
    <FilterBar>
      <SearchInput value={search} onChange={setSearch} placeholder={searchPlaceholder} copyId="proposals.library.search.placeholder" />
      <LayoutItem id="proposal-library.uploaded" name="Uploaded"><Dropdown aria-label="Uploaded" value={uploaded} onValueChange={setUploaded}>
        <option value="">Any time</option><option value="7">Last 7 days</option><option value="90">Last 90 days</option>
      </Dropdown></LayoutItem>
    </FilterBar>
    </Block>
    <Block id="files" name="Proposal files" h={20}>
    {isAdmin && template.data && !template.data.exists && <p role="status" className="warning-message proposal-template-missing">
      <T id="proposals.library.no-template">No proposal template yet, so new proposals aren't drafted for you.</T>{" "}
      <Link to="/documents/templates"><T id="proposals.library.upload-template">Upload one in Documents › Templates</T></Link>
    </p>}
    {duplicateEvents > 0 && <p role="status" className="warning-message proposal-duplicate-count">
      <Plural id="proposals.library.duplicate-events" count={duplicateEvents}
        one="{count} event has more than one proposal." other="{count} events have more than one proposal." />
    </p>}
    {files.loading && !files.data ? <LoadingSkeleton />
      : !rows.length ? <EmptyState title={<T id="proposals.library.no-proposals">No proposals</T>}
        description={<T id="proposals.library.no-proposals-description">Proposals appear here once they are added to an event.</T>} />
      : view === "list"
        ? <div className="table-scroll"><table className="proposal-file-table" aria-label="Proposal files">
          <thead><tr>
            <th><T id="proposals.library.name">Name</T></th>
            <th><T id="proposals.library.file">File</T></th>
            <th><T id="proposals.library.uploaded">Uploaded</T></th>
            <th><T id="proposals.library.event">Event</T></th>
            <th><span className="sr-only"><T id="proposals.library.actions">Actions</T></span></th>
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={row.proposalId}>
            {/* Renamed only on the event page, never here. */}
            <td>{row.title} <Labels row={row} /> <DuplicateWarning row={row} /></td>
            <td><FileLinks row={row} /></td>
            <td>{uploadedOn(row)}</td>
            <td><EventLink row={row} /></td>
            <td><GenerateBeo row={row} /><DeleteProposal row={row} onDeleted={() => files.reload()} /></td>
          </tr>)}</tbody>
        </table></div>
        : <ul className="proposal-file-grid" aria-label="Proposal files">{rows.map((row) => <li key={row.proposalId} className="proposal-file-card">
          <FileText size={28} aria-hidden />
          <strong>{row.title}</strong>
          <Labels row={row} />
          <DuplicateWarning row={row} />
          <FileLinks row={row} />
          <span className="proposal-file-date">{uploadedOn(row)}</span>
          <EventLink row={row} />
          <GenerateBeo row={row} />
          <DeleteProposal row={row} onDeleted={() => files.reload()} />
        </li>)}</ul>}
    </Block>
    </PageGrid>
  </>;
}

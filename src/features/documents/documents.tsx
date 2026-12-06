import { InvoiceStatus } from "../sales/invoices/invoice-status";
import { MultiFilter, useFilterSet } from "../../components/filter-row";
import { confirmDeleteDocument } from "./confirm-delete";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import { Upload } from "lucide-react";
import { Dropdown } from "../../components/ui/Dropdown";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { Button, DataTable, DetailDrawer, FilterBar, LoadingSkeleton, PageHeader, SearchInput, type DeleteResult, ErrorText } from "../../components/shared";
import { useResource } from "../../app/useResource";
import { usePermissions } from "../../app/permissions";
import { T, useCopy } from "../../app/copy";
import { documentsApi, uploadDocument } from "../../services/documents";
import { proposalsApi, uploadProposalVersion } from "../../services/proposals";
import { EventPicker } from "../events/event-picker";
import type { FlowEvent } from "../../../shared/core-records";
import { documentPath } from "../../../shared/documents";
import { STORAGE_UNREACHABLE, StorageUnreachableError } from "../../services/attachments";
import { searchApi } from "../../services/search";
import { sopsApi } from "../../services/sops";
import { documentTypeLabels, documentTypes, type Document, type DocumentType } from "../../../shared/documents";
import type { AttachmentRecordType } from "../../../shared/attachments";
import "./documents.css";
import { formatBusinessDate } from "../../../shared/time";

const linkTypes: { value: AttachmentRecordType; label: string }[] = [
  { value: "document", label: "Unlinked" }, { value: "lead", label: "Leads" },
  { value: "client", label: "Clients" }, { value: "event", label: "Events" },
  { value: "venue", label: "Venues" }, { value: "vendor", label: "Vendors" },
  { value: "inventory_item", label: "Inventory" }, { value: "recipe", label: "Recipes" },
  { value: "sop", label: "SOPs" },
];
export const sizeText = (bytes: number) => bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const extension = (name: string) => name.split(".").at(-1)?.toUpperCase() ?? "FILE";
const latest = (document: Document) => document.versions[0];

function RecordPicker({ value, onChange }: {
  value: { type: AttachmentRecordType; id: string; name: string };
  onChange: (value: { type: AttachmentRecordType; id: string; name: string }) => void;
}) {
  const searchPlaceholder = useCopy("documents.picker.search.placeholder", "Search records…");
  const [term, setTerm] = useState("");
  const search = useResource(["document-link-search", term], () => searchApi.search(term), { enabled: term.trim().length >= 2 });
  const sops = useResource(["document-sop-search", term], () => sopsApi.list(term), { enabled: term.trim().length >= 2 });
  const options = [
    ...(search.data ?? []).map((row) => ({ type: row.type === "item" ? "inventory_item" as const : row.type as AttachmentRecordType, id: row.id, name: row.title })),
    ...(sops.data ?? []).map((row) => ({ type: "sop" as const, id: row.id, name: row.title })),
  ];
  return <div className="document-picker">
    <label><T id="documents.picker.link-to">Link to</T>
      <Dropdown value={value.type} onValueChange={(type) => onChange({ type: type as AttachmentRecordType, id: "", name: "" })}>
        {linkTypes.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
      </Dropdown>
    </label>
    {value.type !== "document" && <>
      <input aria-label="Find a record" placeholder={searchPlaceholder} data-copy-id="documents.picker.search.placeholder"
        value={term} onChange={(event) => setTerm(event.target.value)} />
      {value.id && <p><T id="documents.picker.selected" values={{ name: value.name }}>{"Linked to {name}"}</T></p>}
      {term.trim().length >= 2 && <ul className="document-picker-results">
        {options.filter((row) => row.type === value.type).map((row) =>
          <li key={`${row.type}:${row.id}`}><button type="button" onClick={() => { onChange(row); setTerm(""); }}>{row.name}</button></li>)}
      </ul>}
    </>}
  </div>;
}

function LinkedCell({ row, writable, save }: { row: Document; writable: boolean;
  save: (change: { recordType: AttachmentRecordType; recordId: string }) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [link, setLink] = useState<{ type: AttachmentRecordType; id: string; name: string }>(
    { type: row.recordType, id: row.recordType === "document" ? "" : row.recordId, name: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const commit = async () => {
    if (link.type !== "document" && !link.id) return setError("Pick a linked record.");
    setBusy(true); setError("");
    try { await save({ recordType: link.type, recordId: link.type === "document" ? row.id : link.id }); setEditing(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  return <div className="document-linked-cell">
    <button type="button" disabled={!writable} className="table-edit-trigger" onClick={() => setEditing(true)}>
      {row.recordType === "document" ? <T id="documents.library.unlinked">Unlinked</T>
        : `${row.recordType} · ${row.recordId.slice(0, 8)}`}
    </button>
    {editing && <div className="document-linked-editor">
      <RecordPicker value={link} onChange={setLink} />
      <ErrorText message={error} />
      <Button disabled={busy} onClick={() => void commit()}><T id="documents.library.save-link">Save link</T></Button>
      <Button variant="outline" onClick={() => setEditing(false)}><T id="documents.library.cancel-link">Cancel</T></Button>
    </div>}
  </div>;
}

// Documents › Templates (FLOW-330): the library limited to Template documents.
// Uploading from it makes a Template.
export function TemplatesPage() {
  return <DocumentsPage onlyType="template" />;
}

// The Documents library (FLOW-263). With `onlyType` it lists that type only and
// leaves out the type buttons (Documents › Templates).
export function DocumentsPage({ onlyType }: { onlyType?: DocumentType } = {}) {
  const searchPlaceholder = useCopy("documents.library.search.placeholder", "Search files…");
  const { actor, can } = usePermissions();
  const files = useResource(["documents"], documentsApi.list);
  const [pickedType, setType] = useState<DocumentType | "">("");
  const type = onlyType ?? pickedType;
  const [search, setSearch] = useState("");
  const [linked, setLinked] = useState<string[]>([]);
  const [uploader, setUploader] = useState<string[]>([]);
  const [updated, setUpdated] = useState("");
  const filters = useFilterSet({
    ...(onlyType ? {} : { type: [pickedType, setType, ""] as const }),
    search: [search, setSearch, ""], linked: [linked, setLinked, []], uploader: [uploader, setUploader, []], updated: [updated, setUpdated, ""],
  });
  // /documents?document=<id> opens that file's preview, e.g. a BEO's saved PDF
  // from the BEOs tab (FLOW-265).
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState(() => params.get("document") ?? "");
  const [uploadOpen, setUploadOpen] = useState(false);
  // FLOW-448: a delete from the document page comes back here with its Undo.
  const [undoId, setUndoId] = useState(() => params.get("deleted") ?? "");
  const all = files.data ?? [];
  const data = all.filter((row) =>
    (!type || row.docType === type) &&
    (!search || `${row.name} ${latest(row)?.fileName ?? ""}`.toLowerCase().includes(search.toLowerCase())) &&
    (!linked.length || linked.includes(row.recordType)) &&
    (!uploader.length || uploader.includes(latest(row)?.uploadedBy ?? "")) &&
    (!updated || Date.parse(row.updatedAt) >= Date.now() - Number(updated) * 86_400_000));
  const selected = all.find((row) => row.id === selectedId);
  const reload = () => files.reload();
  const edit = async (id: string, change: Parameters<typeof documentsApi.update>[1]) => {
    await documentsApi.update(id, change);
    reload();
  };
  const remove = async (ids: string[]): Promise<DeleteResult> => {
    const deleted: string[] = [];
    const skipped: DeleteResult["skipped"] = [];
    for (const id of ids) {
      const row = all.find((candidate) => candidate.id === id);
      if (!row) continue;
      if (row.protected) { skipped.push({ id, name: row.name, reason: "kept permanently" }); continue; }
      try { await documentsApi.archive(id); deleted.push(id); }
      catch (cause) { skipped.push({ id, name: row.name, reason: cause instanceof Error ? cause.message : String(cause) }); }
    }
    reload();
    return { deleted, skipped };
  };
  const columns: ColumnDef<Document, unknown>[] = [
    { accessorKey: "name", header: "Name", meta: { edit: "text", canEdit: (row) => can("attachments.write") && row.group !== "invoice", onEdit: (row, value) => edit(row.id, { name: value }) } },
    { accessorKey: "docType", header: "Type", meta: { edit: "select", canEdit: (row) => can("attachments.write") && row.group !== "invoice" && (!row.protected || actor?.role === "admin"),
      editOptions: documentTypes.map((entry) => ({ value: entry, label: documentTypeLabels[entry] })),
      onEdit: (row, value) => edit(row.id, { docType: value as DocumentType }) },
      cell: ({ row }) => <span className={`badge document-type-${row.original.docType}`}>{documentTypeLabels[row.original.docType]}{row.original.invoiceStatus && <> <InvoiceStatus status={row.original.invoiceStatus} /></>}</span> },
    { id: "file", header: "File", accessorFn: (row) => extension(latest(row)?.fileName ?? ""),
      cell: ({ row }) => <span className="badge">{extension(latest(row.original)?.fileName ?? "")}</span> },
    { id: "linked", header: "Linked to", accessorFn: (row) => `${row.recordType}:${row.recordId}`,
      meta: { edit: "select" },
      cell: ({ row }) => <LinkedCell row={row.original} writable={can("attachments.write") && row.original.group !== "invoice"}
        save={(change) => edit(row.original.id, change)} /> },
    { id: "uploaded", header: "Uploaded by", accessorFn: (row) => latest(row)?.uploaderName ?? "—" },
    { accessorKey: "updatedAt", header: "Updated", cell: ({ row }) => formatBusinessDate(row.original.updatedAt) },
    { id: "size", header: "Size", accessorFn: (row) => latest(row)?.size ?? 0, cell: ({ row }) => sizeText(latest(row.original)?.size ?? 0) },
  ];
  const upload = can("attachments.write") && <Button onClick={() => setUploadOpen(true)}><Upload size={16} /><T id="documents.library.upload">Upload</T></Button>;
  const uploaders = [...new Map(all.filter((row) => latest(row)?.uploadedBy)
    .map((row) => [latest(row).uploadedBy!, { value: latest(row).uploadedBy!, label: latest(row).uploaderName ?? "Unknown" }])).values()];
  const filterRow = <FilterBar table="documents.library" state={filters}>
      <SearchInput value={search} onChange={setSearch} placeholder={searchPlaceholder} copyId="documents.library.search.placeholder" />
      <MultiFilter label="Linked to" options={linkTypes} value={linked} onChange={setLinked} />
      <MultiFilter label="Uploaded by" options={uploaders} value={uploader} onChange={setUploader} />
      <Dropdown aria-label="Updated" value={updated} onValueChange={setUpdated}>
        <option value="">Any time</option><option value="7">Last 7 days</option><option value="90">Last 90 days</option>
      </Dropdown>
    </FilterBar>;
  const table = <>
    <ErrorText message={files.error} />
    {files.loading && !files.data ? <LoadingSkeleton /> : <DataTable tableKey="documents.library" exportName={onlyType ? "templates" : "documents"} data={data} columns={columns} onRow={(row) => setSelectedId(row.id)}
      selection={{ rowId: (row) => row.id, onDelete: can("attachments.write") ? remove : undefined,
        onRestore: can("attachments.write") ? async (ids) => { await Promise.all(ids.map((id) => documentsApi.restore(id))); reload(); } : undefined }} />}
  </>;
  return <>
    {onlyType ? <>
      <PageHeader pageKey="documents.templates" title={<T id="documents.templates.title">Document templates</T>}
        subtitle={<T id="documents.templates.subtitle">Proposal, BEO and other blank forms to start from.</T>}>
        {upload}
      </PageHeader>
      <PageGrid pageKey="documents.templates">
        <Block id="documents-table" name="Templates" h={20}>{filterRow}{table}</Block>
      </PageGrid>
    </> : <>
      <PageHeader pageKey="documents.library" title={<T id="documents.library.title">Documents</T>}
        subtitle={<T id="documents.library.subtitle">Files linked to the work they belong to.</T>}>
        {upload}
      </PageHeader>
      <PageGrid pageKey="documents.library">
        {/* FLOW-586: the type tabs and filters sit inside the Documents table. */}
        <Block id="documents-table" name="Documents" h={20}>
          <div className="document-type-tabs">
            <Button variant={type === "" ? "default" : "outline"} onClick={() => setType("")}><T id="documents.library.all">All</T> {all.length}</Button>
            {documentTypes.map((entry) => <Button key={entry} variant={type === entry ? "default" : "outline"} onClick={() => setType(entry)}>
              {documentTypeLabels[entry]} {all.filter((row) => row.docType === entry).length}
            </Button>)}
          </div>
          {filterRow}{table}
        </Block>
      </PageGrid>
    </>}
    {/* FLOW-448: the preview with Open and Delete only. Open goes to the full
        document page (a proposal opens its proposal page); the preview shows the
        file inline and never downloads it (FLOW-451). */}
    {selected && <DetailDrawer open onClose={() => setSelectedId("")} title={selected.name}
      description={<T id="documents.preview.description-preview">File preview</T>} wide>
      {latest(selected)?.contentType === "application/pdf" && latest(selected)?.url
        ? <PanelPdfPreview key={latest(selected).id} url={latest(selected).url!} />
        : latest(selected)?.contentType.startsWith("image/") && latest(selected)?.url
          ? <img className="document-preview" src={latest(selected).url!} alt={selected.name} />
          : <p><T id="documents.preview.no-preview">Preview is unavailable for this file type.</T></p>}
      <p>{documentTypeLabels[selected.docType]} · {sizeText(latest(selected)?.size ?? 0)}</p>
      <div className="document-panel-actions">
        <Button onClick={() => navigate(documentPath(selected))}><T id="documents.preview.open">Open</T></Button>
        {can("attachments.write") && !selected.protected && <Button variant="destructive" onClick={() => { void confirmDeleteDocument().then((ok) => { if (ok) void remove([selected.id]).then((result) => { if (result.deleted.length) { setUndoId(selected.id); setSelectedId(""); } }); }); }}>
          <T id="documents.preview.delete">Delete</T>
        </Button>}
      </div>
    </DetailDrawer>}
    {undoId && <div role="status" className="table-undo-toast"><T id="documents.library.deleted">Document deleted.</T>
      <Button variant="outline" onClick={() => void documentsApi.restore(undoId).then(() => { setUndoId(""); reload(); })}><T id="documents.library.undo">Undo</T></Button>
    </div>}
    {uploadOpen && <DocumentUpload onClose={() => setUploadOpen(false)} onSaved={reload} presetType={onlyType} />}
  </>;
}

// A storage upload that never reached R2 shows the editable message (FLOW-331).
const uploadError = (cause: unknown, unreachable: string) =>
  cause instanceof StorageUnreachableError ? unreachable : cause instanceof Error ? cause.message : String(cause);

// Also the Kitchen screen's "+ Upload menu" (FLOW-267), with the type preset.
export function DocumentUpload({ onClose, onSaved, presetType = "other" }: { onClose: () => void; onSaved: () => void; presetType?: DocumentType }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<DocumentType>(presetType);
  const [link, setLink] = useState<{ type: AttachmentRecordType; id: string; name: string }>({ type: "document", id: "", name: "" });
  // FLOW-443: a Proposal goes on an event as a real proposal.
  const [event, setEvent] = useState<FlowEvent | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const unreachable = useCopy("documents.upload.storage-unreachable", STORAGE_UNREACHABLE);
  const proposal = type === "proposal";
  const save = async () => {
    if (!file) return setError("Choose a file.");
    if (proposal && !event) return setError("Choose the proposal's event.");
    if (!proposal && link.type !== "document" && !link.id) return setError("Pick a linked record.");
    setBusy(true); setError("");
    try {
      if (proposal && event) {
        // A retry after a failed upload uploads to the proposal already made.
        let id = proposalId;
        if (!id) {
          id = (await proposalsApi.create({ eventId: event.id, title: name.trim().replace(/\.(docx|pdf)$/i, "") || event.title })).id;
          setProposalId(id);
        }
        await uploadProposalVersion(id, [file]);
      } else await uploadDocument(file, { name: name.trim() || file.name, docType: type, recordType: link.type,
        recordId: link.id || undefined });
      onSaved(); onClose();
    } catch (cause) { setError(uploadError(cause, unreachable)); }
    finally { setBusy(false); }
  };
  return <DetailDrawer open onClose={onClose} title={<T id="documents.upload.title">Upload document</T>}
    description={<T id="documents.upload.description">PDF, Word, Excel, JPG, PNG or HEIC. Maximum 25 MB.</T>}>
    <ErrorText message={error} />
    <label className="document-drop-zone" onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); const picked = event.dataTransfer.files[0];
        if (picked) { setFile(picked); if (!name) setName(picked.name); } }}>
      <T id="documents.upload.drop">Choose or drop a file</T>
      <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.heic" onChange={(event) => {
        const picked = event.target.files?.[0] ?? null; setFile(picked); if (picked && !name) setName(picked.name);
      }} />
    </label>
    <label><T id="documents.upload.name">Name</T><input value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label><T id="documents.upload.type">Type</T><Dropdown value={type} onValueChange={(next) => setType(next as DocumentType)}>
      {documentTypes.map((entry) => <option key={entry} value={entry}>{documentTypeLabels[entry]}</option>)}
    </Dropdown></label>
    {proposal ? <>
      <p className="muted"><T id="documents.upload.proposal-hint">A proposal is a Word (.docx) file or a PDF, added to its event's proposals.</T></p>
      <EventPicker value={event} onChange={setEvent} />
    </> : <RecordPicker value={link} onChange={setLink} />}
    <Button disabled={busy || !file} onClick={() => void save()}><T id="documents.upload.save">Upload</T></Button>
  </DetailDrawer>;
}

// FLOW-450: the panel's PDF preview shows the loading indicator until the
// browser has loaded it.
function PanelPdfPreview({ url }: { url: string }) {
  const [loaded, setLoaded] = useState(false);
  return <div className="document-preview-frame">
    {!loaded && <LoadingSkeleton label={<T id="documents.preview.loading">Loading preview…</T>} />}
    <iframe className="document-preview" title="Document preview" src={`${url}#page=1`} onLoad={() => setLoaded(true)} />
  </div>;
}

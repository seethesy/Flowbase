import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useBlocker, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, GripVertical, ImagePlus, Lock, Plus, Trash2 } from "lucide-react";
import {
  blockTitle,
  pricedSectionLabels,
  rich,
  type BlockOf,
  type TemplateBlock,
} from "../../../../shared/document-template";
import { EDIT_LOCK_RENEW_SECONDS, proposalPath, type ProposalEditLock } from "../../../../shared/proposals";
import { formatCents, parseDollars } from "../../../../shared/proposal-pricing";
import type { CustomSection, DocumentPhoto, ScheduleRow, StructuredContext, StructuredDocument } from "../../../../shared/structured-document";
import { formatBusinessDateTime } from "../../../../shared/time";
import type { FlowEvent } from "../../../../shared/core-records";
import { T, useCopy } from "../../../app/copy";
import { queryClient } from "../../../app/queryClient";
import { useResource } from "../../../app/useResource";
import { Button, ConfirmationDialog, ErrorText, LoadingSkeleton } from "../../../components/shared";
import { TimeInput } from "../../../components/shared/time-input";
import { Dropdown } from "../../../components/ui/Dropdown";
import { allPages, eventsApi, venuesApi } from "../../../services/core";
import { attachmentsApi } from "../../../services/attachments";
import { uploadPhoto } from "../../../services/photos";
import { proposalsApi, uploadProposalVersion } from "../../../services/proposals";
import { useUploadError } from "../../common/upload-error";
import { ListSelect } from "../../common/list-fields";
import { EventClientInput } from "../../events/event-detail";
import { countOf, draftOf, type EventDraft } from "../../events/event-form";
import { DownloadMenu } from "../../documents/export/download-menu";
import { saveBlob } from "../../documents/export/download";
import { proposalFileName, type ExportFormat } from "../../documents/export/file-names";
import { DocumentPreview } from "../../documents/render/document-preview";
import { buildProposalModel } from "../../documents/render/proposal-model";
import { loadPictures, renderInputOf, structuredFiles } from "../../documents/render/structured-files";
import type { DocImage } from "../../documents/export/doc-model";
import { DOCX_TYPE } from "../../../../shared/proposals";
import { BreakdownEditor, CateringEditor, FeesEditor, RentalsEditor, StaffingEditor } from "./priced-sections";
import { RichField } from "./rich-field";
import { RichView } from "./rich-view";
import { clearStructuredDraft, readStructuredDraft, structuredDraftKey, writeStructuredDraft, type StructuredDraft } from "./structured-draft";
import "./structured-editor.css";

// FLOW-517: the structured proposal editor. A proposal is generated from the
// event's fields and the default template (New from template); each data field
// is an input that saves to the event (PUT /api/events/:id, audited; FLOW-395
// keeps other proposals in step); the client-facing wording stays locked
// (edited only in Settings › Templates); the salesperson adds one-off custom
// sections and photos. Save as new version renders the PDF and the Word file
// (FLOW-516) and uploads them with the document as a new, immutable version.
// One person edits at a time (the FLOW-401 edit lock) and the work is kept on
// this device while it is typed.

type LockState = { status: "pending" } | { status: "mine" } | { status: "held"; lock: ProposalEditLock } | { status: "lost"; lock: ProposalEditLock } | { status: "refused"; message: string };
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const move = <Item,>(list: Item[], index: number, by: number) => {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + by, 0, item);
  return next;
};
const eventDraftOf = (event: FlowEvent): EventDraft => ({ ...draftOf(event), assignedSalespersonId: event.assignedSalespersonId });

export function StructuredEditor({ proposalId, fresh, userId }: { proposalId: string; fresh: boolean; userId: string }) {
  const navigate = useNavigate();
  const uploadError = useUploadError();
  const [context, setContext] = useState<StructuredContext | null>(null);
  const [document, setDocument] = useState<StructuredDocument | null>(null);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const [offer, setOffer] = useState<StructuredDraft | null>(null);
  const [lock, setLock] = useState<LockState>({ status: "pending" });
  const [confirmTakeOver, setConfirmTakeOver] = useState(false);
  const [pictureUrls, setPictureUrls] = useState<Record<string, string>>({});
  const [pictures, setPictures] = useState<Map<string, DocImage>>(new Map());
  const dirtyRef = useRef(false);
  // FLOW-522: custom sections are dragged, or moved with Alt+Up/Down, in the rail.
  const dragFrom = useRef<number | null>(null);
  const railRows = useRef<(HTMLLIElement | null)[]>([]);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const key = structuredDraftKey(userId, proposalId, fresh ? null : context?.versionId ?? null);

  // The document: the current structured version's, or a fresh one.
  useEffect(() => {
    let live = true;
    (fresh ? proposalsApi.newStructured(proposalId) : proposalsApi.structured(proposalId))
      .then((loaded) => {
        if (!live) return;
        setContext(loaded);
        setDocument(loaded.document);
        setPictureUrls(loaded.pictures);
        setOffer(readStructuredDraft(structuredDraftKey(userId, proposalId, fresh ? null : loaded.versionId)));
      })
      .catch((cause: Error) => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [proposalId, fresh, userId]);

  useEffect(() => {
    let live = true;
    void loadPictures(pictureUrls).then((loaded) => { if (live) setPictures(loaded); });
    return () => { live = false; };
  }, [pictureUrls]);

  // One editor at a time (AC7): the FLOW-401 lock.
  const take = useCallback(async (takeOver: boolean) => {
    try {
      const result = await proposalsApi.editLock(proposalId, takeOver);
      setLock(result.mine ? { status: "mine" } : { status: "held", lock: result });
    } catch (cause) {
      setLock({ status: "refused", message: (cause as Error).message });
    }
  }, [proposalId]);
  useEffect(() => { void take(false); }, [take]);
  const mine = lock.status === "mine";
  useEffect(() => {
    if (!mine) return;
    const renew = setInterval(() => {
      proposalsApi.editLock(proposalId, false)
        .then((result) => { if (!result.mine) setLock({ status: "lost", lock: result }); })
        .catch(() => { /* the next renewal tries again */ });
    }, EDIT_LOCK_RENEW_SECONDS * 1000);
    return () => {
      clearInterval(renew);
      void proposalsApi.releaseEditLock(proposalId).catch(() => undefined);
    };
  }, [mine, proposalId]);

  // Leaving with unsaved changes warns; the work stays on this device.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirtyRef.current && currentLocation.pathname !== nextLocation.pathname);

  const editable = mine && !!document && !saving;
  const change = (next: StructuredDocument) => {
    setDocument(next);
    dirtyRef.current = true;
    setDirty(true);
    writeStructuredDraft(key, next);
  };
  // Template blocks keep their order; only the custom sections move (FLOW-522).
  const moveCustom = (from: number, to: number) => {
    if (!document || !editable || from === to || to < 0 || to >= document.customSections.length) return;
    change({ ...document, customSections: move(document.customSections, from, to - from) });
    // Keep the moved section focused, so the keys can keep moving it (AC2).
    requestAnimationFrame(() => railRows.current[to]?.focus());
  };

  // The event's values after a field was saved to the event (AC2).
  const refreshValues = useCallback(async () => {
    const latest = context?.versionId && !fresh ? await proposalsApi.structured(proposalId) : await proposalsApi.newStructured(proposalId);
    setContext((current) => current && { ...current, values: latest.values, guestCount: latest.guestCount, salesperson: latest.salesperson, eventTitle: latest.eventTitle });
  }, [context?.versionId, fresh, proposalId]);

  const input = useMemo(() => (context && document ? renderInputOf(context, { ...document, values: context.values }, pictures) : null), [context, document, pictures]);
  const model = useMemo(() => (preview && input ? buildProposalModel(input) : null), [preview, input]);

  const exportFile = async (format: ExportFormat) => {
    if (!input || !context) return;
    const { docx, pdf } = await structuredFiles(input);
    const fileName = proposalFileName(context.eventTitle, context.versionNumber, format);
    saveBlob(format === "docx" ? docx : pdf, fileName);
  };

  const save = async () => {
    if (!input || !context || !document) return;
    setSaving(true);
    setError("");
    try {
      const saved = { ...document, values: context.values };
      const { docx, pdf } = await structuredFiles({ ...input, document: saved });
      const name = proposalFileName(context.eventTitle, null, "docx").replace(/\.docx$/, "");
      await uploadProposalVersion(proposalId, [
        new File([docx], `${name}.docx`, { type: DOCX_TYPE }),
        new File([pdf], `${name}.pdf`, { type: "application/pdf" }),
      ], saved);
      clearStructuredDraft(key);
      dirtyRef.current = false;
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["proposal", proposalId] });
      navigate(proposalPath(proposalId));
    } catch (cause) {
      setError(uploadError(cause));
    } finally {
      setSaving(false);
    }
  };

  if (error && !context) return <ErrorText message={error} />;
  if (!context || !document) return <LoadingSkeleton />;

  if (preview)
    return (
      <div className="structured-preview">
        <div className="structured-preview-bar">
          <Button variant="outline" onClick={() => setPreview(false)}><ArrowLeft size={14} aria-hidden /><T id="structured-editor.preview.back">Back to editor</T></Button>
          <span className="muted"><T id="structured-editor.preview.note">Client preview: exactly what the PDF contains.</T></span>
        </div>
        <DocumentPreview model={model} />
      </div>
    );

  const custom = context.template.content.blocks.find((block) => block.kind === "custom");
  return (
    <div className="structured-editor">
      <div className="structured-editor-head">
        <nav aria-label="Proposal and version" className="muted structured-editor-crumbs">
          <Link to={proposalPath(proposalId)}>{context.proposalTitle}</Link>{" › "}
          {context.versionNumber && !fresh
            ? <T id="structured-editor.head.version" values={{ number: context.versionNumber }}>{"Version {number}"}</T>
            : <T id="structured-editor.head.new">New from template</T>}
        </nav>
        <span className="structured-editor-state" role="status">
          {dirty ? <T id="structured-editor.head.unsaved">Draft · unsaved changes</T> : <T id="structured-editor.head.saved">No unsaved changes</T>}
        </span>
        <div className="structured-editor-actions">
          <Button variant="outline" onClick={() => setPreview(true)}><T id="structured-editor.head.preview">Client preview</T></Button>
          <DownloadMenu label={`${context.proposalTitle} draft`} onDownload={exportFile} />
          <Button disabled={!editable || (!dirty && !fresh)} onClick={() => void save()}>
            {saving ? <T id="structured-editor.head.saving">Saving…</T> : <T id="structured-editor.head.save">Save as new version</T>}
          </Button>
        </div>
      </div>
      {lock.status === "held" && (
        <div role="status" className="warning-message doc-editor-lock">
          <T id="proposal-editor.lock.held" values={{ name: lock.lock.holder?.name || "Someone", since: lock.lock.since ? formatBusinessDateTime(new Date(lock.lock.since)) : "" }}>
            {"{name} is editing this proposal (since {since}). You're viewing it read-only."}
          </T>{" "}
          <Button variant="outline" onClick={() => setConfirmTakeOver(true)}><T id="proposal-editor.lock.take-over">Take over</T></Button>
        </div>
      )}
      {lock.status === "lost" && (
        <p role="alert" className="warning-message">
          <T id="proposal-editor.lock.lost" values={{ name: lock.lock.holder?.name || "Someone" }}>
            {"{name} took over editing. Your changes are kept on this device; you can't save them here now."}
          </T>
        </p>
      )}
      {lock.status === "refused" && <ErrorText message={lock.message} />}
      {offer && editable && (
        <div role="status" className="doc-editor-draft">
          <T id="proposal-editor.draft.offer" values={{ at: formatBusinessDateTime(new Date(offer.savedAt)) }}>{"You have unsaved changes from {at} on this device."}</T>{" "}
          <Button onClick={() => { change(offer.document); setOffer(null); }}><T id="proposal-editor.draft.restore">Restore them</T></Button>
          <Button variant="ghost" onClick={() => { clearStructuredDraft(key); setOffer(null); }}><T id="proposal-editor.draft.discard">Discard</T></Button>
        </div>
      )}
      <ErrorText message={error} />
      <ColorKey />
      <div className="structured-editor-body">
        <nav className="structured-editor-rail" aria-label="Sections">
          <h3><T id="structured-editor.rail.title">Sections</T></h3>
          {editable && document.customSections.length > 1 && (
            <p className="muted structured-rail-hint"><T id="structured-editor.rail.reorder-hint">Drag a custom section, or focus it and press Alt+Up or Alt+Down, to move it.</T></p>
          )}
          <ol>
            {context.template.content.blocks.map((block) => (
              <li key={block.id} className={`structured-rail-item structured-kind-${block.kind}`}>
                <a href={`#block-${block.id}`}>{blockTitle(block)}</a>
                {block.kind === "custom" && document.customSections.length > 0 && (
                  <ol className="structured-rail-custom">
                    {document.customSections.map((section, index) => (
                      <li key={section.id} ref={(element) => { railRows.current[index] = element; }} tabIndex={editable ? 0 : undefined}
                        draggable={editable} className={dragOver === index ? "structured-rail-drop" : undefined}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget || !event.altKey) return;
                          if (event.key === "ArrowUp") { event.preventDefault(); moveCustom(index, index - 1); }
                          else if (event.key === "ArrowDown") { event.preventDefault(); moveCustom(index, index + 1); }
                        }}
                        onDragStart={(event) => { dragFrom.current = index; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", section.id); }}
                        onDragOver={(event) => { if (dragFrom.current === null) return; event.preventDefault(); setDragOver(index); }}
                        onDragLeave={() => setDragOver((current) => (current === index ? null : current))}
                        onDragEnd={() => { dragFrom.current = null; setDragOver(null); }}
                        onDrop={(event) => {
                          event.preventDefault();
                          const from = dragFrom.current;
                          dragFrom.current = null;
                          setDragOver(null);
                          if (from !== null) moveCustom(from, index);
                        }}>
                        <GripVertical size={12} aria-hidden className="structured-rail-grip" />
                        <a href={`#custom-${section.id}`} draggable={false}>{section.title || <T id="structured-editor.rail.untitled">Untitled section</T>}</a>
                        <Button variant="ghost" size="icon" aria-label={`Move ${section.title || "section"} up`} disabled={!editable || index === 0}
                          onClick={() => change({ ...document, customSections: move(document.customSections, index, -1) })}><ArrowUp size={12} aria-hidden /></Button>
                        <Button variant="ghost" size="icon" aria-label={`Move ${section.title || "section"} down`} disabled={!editable || index === document.customSections.length - 1}
                          onClick={() => change({ ...document, customSections: move(document.customSections, index, 1) })}><ArrowDown size={12} aria-hidden /></Button>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ol>
        </nav>
        <div className="structured-editor-blocks">
          {context.template.content.blocks.map((block) => (
            <BlockEditor key={block.id} block={block} context={context} document={document} editable={editable}
              onChange={change} onError={setError} onEventSaved={refreshValues}
              pictureUrls={pictureUrls} onPictures={(more) => setPictureUrls((current) => ({ ...current, ...more }))}
              customAllowed={Boolean(custom)} />
          ))}
        </div>
      </div>
      <ConfirmationDialog open={confirmTakeOver} onClose={() => setConfirmTakeOver(false)}
        title={<T id="proposal-editor.lock.take-over-title">Take over editing?</T>}
        confirmLabel={<T id="proposal-editor.lock.take-over">Take over</T>}
        onConfirm={async () => { setConfirmTakeOver(false); await take(true); }}>
        <T id="proposal-editor.lock.take-over-body" values={{ name: lock.status === "held" ? lock.lock.holder?.name || "Someone" : "Someone" }}>
          {"{name} can't save their changes once you take over."}
        </T>
      </ConfirmationDialog>
      <ConfirmationDialog open={blocker.state === "blocked"} onClose={() => blocker.reset?.()}
        title={<T id="proposal-editor.leave.title">Leave without saving?</T>}
        confirmLabel={<T id="proposal-editor.leave.confirm">Leave</T>}
        onConfirm={() => blocker.proceed?.()}>
        <T id="proposal-editor.leave.body">Your changes aren't a new version yet. They stay on this device and are offered when you edit this proposal again.</T>
      </ConfirmationDialog>
    </div>
  );
}

function ColorKey() {
  const entries: [string, ReactNode][] = [
    ["locked", <T key="l" id="structured-editor.key.locked">Locked client text</T>],
    ["fields", <T key="f" id="structured-editor.key.field">Field</T>],
    ["priced", <T key="p" id="structured-editor.key.priced">Priced section</T>],
    ["custom", <T key="c" id="structured-editor.key.custom">Custom section</T>],
    ["photos", <T key="ph" id="structured-editor.key.photos">Photos</T>],
  ];
  return (
    <ul className="structured-key" aria-label="Colour key">
      {entries.map(([kind, label]) => <li key={kind}><span className={`structured-key-swatch structured-kind-${kind}`} aria-hidden />{label}</li>)}
    </ul>
  );
}

type BlockProps = {
  block: TemplateBlock;
  context: StructuredContext;
  document: StructuredDocument;
  editable: boolean;
  onChange: (document: StructuredDocument) => void;
  onError: (message: string) => void;
  onEventSaved: () => Promise<void>;
  pictureUrls: Record<string, string>;
  onPictures: (urls: Record<string, string>) => void;
  customAllowed: boolean;
};

function BlockEditor(props: BlockProps) {
  const { block, context, document } = props;
  const frame = (children: ReactNode, title: ReactNode = blockTitle(block)) => (
    <section id={`block-${block.id}`} className={`structured-block structured-kind-${block.kind}`} aria-label={blockTitle(block)}>
      <h3>{title}</h3>
      {children}
    </section>
  );
  switch (block.kind) {
    case "locked":
      return frame(
        <>
          <p className="structured-lock-label"><Lock size={12} aria-hidden /> <T id="structured-editor.locked.hint">Locked client text: edited only in Settings › Templates.</T></p>
          <RichView doc={block.content} values={{ ...context.values, ...(context.salesperson && { salesperson: context.salesperson.name || context.values.salesperson, salespersonTitle: context.salesperson.title, salespersonEmail: context.salesperson.email, salespersonPhone: context.salesperson.phone }) }} />
        </>,
      );
    case "fields":
      return frame(<FieldsEditor {...props} block={block} />);
    case "priced":
      return frame(
        <>
          {block.optional && <p className="muted"><T id="structured-editor.priced.optional">Optional: printed only when it has lines.</T></p>}
          {/* FLOW-518: each priced section's own editor; Drinks arrives with FLOW-519. */}
          {block.section === "catering_quote" ? <CateringEditor {...props} />
            : block.section === "staffing" ? <StaffingEditor {...props} />
              : block.section === "rentals" ? <RentalsEditor {...props} />
                : block.section === "fees" ? <FeesEditor {...props} />
                  : <p className="muted"><T id="structured-editor.priced.hint" values={{ section: pricedSectionLabels[block.section] }}>{"{section}: its lines and prices are added in this section's editor (coming next). They print in the client preview."}</T></p>}
        </>,
      );
    case "team":
      return frame(
        document.team.length
          ? <ul>{document.team.map((member) => <li key={member.id}>{member.name}</li>)}</ul>
          : <p className="muted"><T id="structured-editor.team.none">No team members yet. They are added in The Team's editor (coming next).</T></p>,
      );
    case "breakdown":
      return frame(
        <>
          <p className="muted"><T id="structured-editor.breakdown.hint">Worked out from the priced sections, custom sections' priced lines, and the template's fees, discounts and taxes.</T></p>
          <BreakdownEditor {...props} block={block} />
        </>,
      );
    case "custom":
      return frame(<CustomSections {...props} />);
    case "photos":
      return frame(<PhotosEditor {...props} block={block} />);
    case "page_break":
      return <hr id={`block-${block.id}`} className="structured-page-break" aria-label="Page break" />;
  }
}

// --- Fields (AC1, AC2) ------------------------------------------------------------

function FieldsEditor({ block, context, document, editable, onChange, onError, onEventSaved }: BlockProps & { block: BlockOf<"fields"> }) {
  const event = useResource(["event", context.eventId], () => eventsApi.get(context.eventId));
  const venues = useResource(["venues", "all"], () => allPages((cursor) => venuesApi.list({}, cursor)), { reference: true });
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = useRef<string>("");
  if (event.data && !draft) {
    const made = eventDraftOf(event.data);
    saved.current = JSON.stringify(made);
    setDraft(made);
  }
  // Writes the event when the draft differs from what was saved.
  const commit = async (next: EventDraft) => {
    if (!event.data || JSON.stringify(next) === saved.current) return;
    if (!next.title.trim() || !next.date || !next.startTime) return onError("The event's name, date and start time are required.");
    setSaving(true);
    try {
      const updated = await eventsApi.update(context.eventId, {
        ...next,
        clientId: next.clientId || null,
        guestCount: countOf(next.guestCount),
        servingsCount: countOf(next.servingsCount),
        updatedAt: event.data.updatedAt,
      });
      event.replace(updated);
      const made = eventDraftOf(updated);
      saved.current = JSON.stringify(made);
      setDraft(made);
      onError("");
      void queryClient.invalidateQueries({ queryKey: ["event", context.eventId] });
      await onEventSaved();
    } catch (cause) {
      onError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const set = (change: Partial<EventDraft>, now = false) => {
    if (!draft) return;
    const next = { ...draft, ...change };
    setDraft(next);
    if (now) void commit(next);
  };
  const blur = () => { if (draft) void commit(draft); };
  const disabled = !editable || saving || !draft;

  const fieldFor = (key: BlockOf<"fields">["fields"][number]): ReactNode => {
    if (!draft) return null;
    switch (key) {
      case "clientName":
        return <EventClientInput clientId={draft.clientId} pocContactId={draft.pocContactId ?? null} onChange={(picked) => set(picked, true)} />;
      case "phone": case "email": case "budget":
        return <span className="structured-field-readonly">{context.values[key] || "—"} <small className="muted"><T id="structured-editor.fields.from-contact">From the record's contact</T></small></span>;
      case "location":
        return (
          <span className="info-item-inputs">
            <Dropdown aria-label="Venue" value={draft.venueId ?? ""} disabled={disabled} onChange={(change) => set({ venueId: change.target.value || null }, true)}>
              <option value="">No venue (use the address)</option>
              {(venues.data ?? []).map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
            </Dropdown>
            <input aria-label="Address" value={draft.address ?? ""} maxLength={500} disabled={disabled} onChange={(change) => set({ address: change.target.value })} onBlur={blur} />
          </span>
        );
      case "guestCount":
        return <input aria-label="# of Guests" type="number" min={0} value={draft.guestCount} disabled={disabled} onChange={(change) => set({ guestCount: change.target.value })} onBlur={blur} />;
      case "date":
        return <input aria-label="Date" type="date" value={draft.date} disabled={disabled} onChange={(change) => set({ date: change.target.value })} onBlur={blur} />;
      case "duration": case "time":
        return (
          <span className="info-item-inputs">
            <TimeInput aria-label="Start time" value={draft.startTime} disabled={disabled} onChange={(change) => set({ startTime: change.target.value })} onBlur={blur} />
            <TimeInput aria-label="End time" value={draft.endTime ?? ""} disabled={disabled} onChange={(change) => set({ endTime: change.target.value || null })} onBlur={blur} />
          </span>
        );
      case "eventTitle":
        return <input aria-label="Event title" value={draft.title} maxLength={200} disabled={disabled} onChange={(change) => set({ title: change.target.value })} onBlur={blur} />;
      case "eventType":
        return <ListSelect label="Event type" list="event_type" value={draft.eventType ?? ""} onChange={(value) => set({ eventType: value }, true)} />;
    }
  };

  const labels: Record<BlockOf<"fields">["fields"][number], ReactNode> = {
    clientName: <T id="structured-editor.fields.client">Client</T>,
    phone: <T id="structured-editor.fields.phone">Phone</T>,
    email: <T id="structured-editor.fields.email">Email</T>,
    location: <T id="structured-editor.fields.location">Location</T>,
    guestCount: <T id="structured-editor.fields.guests"># of Guests</T>,
    date: <T id="structured-editor.fields.date">Date</T>,
    duration: <T id="structured-editor.fields.duration">Duration</T>,
    eventTitle: <T id="structured-editor.fields.event-title">Event title</T>,
    eventType: <T id="structured-editor.fields.event-type">Event type</T>,
    time: <T id="structured-editor.fields.time">Time</T>,
    budget: <T id="structured-editor.fields.budget">Budget</T>,
  };
  return (
    <>
      {block.fields.length > 0 && (
        <>
          <p className="muted"><T id="structured-editor.fields.synced">These are the event's own details: a change here saves to the event.</T></p>
          {!draft && <LoadingSkeleton compact />}
          {draft && (
            <dl className="structured-fields">
              {block.fields.map((key) => (
                <div key={key} className="structured-field">
                  <dt>{labels[key]}</dt>
                  <dd>{fieldFor(key)}</dd>
                </div>
              ))}
            </dl>
          )}
          {saving && <small className="muted" role="status"><T id="structured-editor.fields.saving">Saving to the event…</T></small>}
        </>
      )}
      {block.schedule && <ScheduleEditor rows={document.schedule} editable={editable} onChange={(schedule) => onChange({ ...document, schedule })} />}
    </>
  );
}

function ScheduleEditor({ rows, editable, onChange }: { rows: ScheduleRow[]; editable: boolean; onChange: (rows: ScheduleRow[]) => void }) {
  const timePlaceholder = useCopy("structured-editor.schedule.time.placeholder", "7pm-8pm");
  const update = (index: number, change: Partial<ScheduleRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  return (
    <div className="structured-schedule">
      <h4><T id="structured-editor.schedule.title">Schedule</T></h4>
      {rows.length === 0 && <p className="muted"><T id="structured-editor.schedule.none">No schedule rows yet.</T></p>}
      {rows.map((row, index) => (
        <div key={row.id} className="structured-schedule-row">
          <input aria-label={`Time for schedule row ${index + 1}`} placeholder={timePlaceholder} data-copy-id="structured-editor.schedule.time.placeholder" value={row.time} maxLength={60} disabled={!editable} onChange={(event) => update(index, { time: event.target.value })} />
          <input aria-label={`Description for schedule row ${index + 1}`} value={row.description} maxLength={500} disabled={!editable} onChange={(event) => update(index, { description: event.target.value })} />
          <Button variant="ghost" size="icon" aria-label={`Move schedule row ${index + 1} up`} disabled={!editable || index === 0} onClick={() => onChange(move(rows, index, -1))}><ArrowUp size={14} aria-hidden /></Button>
          <Button variant="ghost" size="icon" aria-label={`Move schedule row ${index + 1} down`} disabled={!editable || index === rows.length - 1} onClick={() => onChange(move(rows, index, 1))}><ArrowDown size={14} aria-hidden /></Button>
          <Button variant="destructive-ghost" size="icon" aria-label={`Remove schedule row ${index + 1}`} disabled={!editable} onClick={() => onChange(rows.filter((_, at) => at !== index))}><Trash2 size={14} aria-hidden /></Button>
        </div>
      ))}
      <Button variant="outline" disabled={!editable || rows.length >= 50} onClick={() => onChange([...rows, { id: newId("row"), time: "", description: "" }])}>
        <Plus size={14} aria-hidden /><T id="structured-editor.schedule.add">Add schedule row</T>
      </Button>
    </div>
  );
}

// --- Custom sections (AC4) -----------------------------------------------------------

function CustomSections({ document, editable, onChange }: BlockProps) {
  const sections = document.customSections;
  const update = (index: number, change: Partial<CustomSection>) =>
    onChange({ ...document, customSections: sections.map((section, at) => (at === index ? { ...section, ...change } : section)) });
  return (
    <div className="structured-custom-list">
      {sections.map((section, index) => (
        <article key={section.id} id={`custom-${section.id}`} className="structured-custom">
          <div className="structured-custom-head">
            <input aria-label={`Title of custom section ${index + 1}`} value={section.title} maxLength={200} disabled={!editable}
              onChange={(event) => update(index, { title: event.target.value })} />
            <Button variant="destructive-ghost" size="icon" aria-label={`Remove ${section.title || `custom section ${index + 1}`}`} disabled={!editable}
              onClick={() => onChange({ ...document, customSections: sections.filter((_, at) => at !== index) })}><Trash2 size={14} aria-hidden /></Button>
          </div>
          <RichField label={`Text of ${section.title || `custom section ${index + 1}`}`} value={section.content} disabled={!editable}
            onChange={(content) => update(index, { content })} />
          <CustomLines section={section} editable={editable} onChange={(lines) => update(index, { lines })} />
        </article>
      ))}
      <Button variant="outline" disabled={!editable || sections.length >= 30}
        onClick={() => onChange({ ...document, customSections: [...sections, { id: newId("custom"), title: "New section", content: rich.doc(rich.p("")), lines: [] }] })}>
        <Plus size={14} aria-hidden /><T id="structured-editor.custom.add">Add custom section</T>
      </Button>
    </div>
  );
}

function CustomLines({ section, editable, onChange }: { section: CustomSection; editable: boolean; onChange: (lines: CustomSection["lines"]) => void }) {
  // Amounts stay as typed until they are dollars.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const label = section.title || "custom section";
  return (
    <div className="structured-custom-lines">
      {section.lines.map((line, index) => (
        <div key={line.id} className="structured-custom-line">
          <input aria-label={`Priced line ${index + 1} name in ${label}`} value={line.name} maxLength={200} disabled={!editable}
            onChange={(event) => onChange(section.lines.map((one, at) => (at === index ? { ...one, name: event.target.value } : one)))} />
          <input aria-label={`Priced line ${index + 1} amount in ${label}`} inputMode="decimal" disabled={!editable}
            value={typed[line.id] ?? (line.amountCents / 100).toFixed(2)}
            onChange={(event) => {
              setTyped({ ...typed, [line.id]: event.target.value });
              const cents = parseDollars(event.target.value);
              if (cents !== undefined) onChange(section.lines.map((one, at) => (at === index ? { ...one, amountCents: cents ?? 0 } : one)));
            }} />
          <span className="muted">{formatCents(line.amountCents)}</span>
          <Button variant="destructive-ghost" size="icon" aria-label={`Remove priced line ${index + 1} in ${label}`} disabled={!editable}
            onClick={() => onChange(section.lines.filter((_, at) => at !== index))}><Trash2 size={14} aria-hidden /></Button>
        </div>
      ))}
      <Button variant="ghost" disabled={!editable || section.lines.length >= 50}
        onClick={() => onChange([...section.lines, { id: newId("line"), name: "Item", amountCents: 0 }])}>
        <Plus size={14} aria-hidden /><T id="structured-editor.custom.add-line">Add priced line</T>
      </Button>
    </div>
  );
}

// --- Photos (AC5) ----------------------------------------------------------------------

function PhotosEditor({ block, context, document, editable, onChange, onError, pictureUrls, onPictures }: BlockProps & { block: BlockOf<"photos"> }) {
  const eventPhotos = useResource(["attachments", "event", context.eventId], () => attachmentsApi.list("event", context.eventId));
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const photos = document.photos;
  const full = photos.length >= block.maxPhotos;
  const available = (eventPhotos.data ?? []).filter((one) => one.kind === "photo" && !photos.some((photo) => photo.attachmentId === one.id));
  const add = (attachment: { id: string; caption: string; urls: Partial<Record<string, string>> }) => {
    if (full) return onError(`This template allows at most ${block.maxPhotos} photos.`);
    const url = attachment.urls.display ?? attachment.urls.thumb;
    if (url) onPictures({ [attachment.id]: url });
    onChange({ ...document, photos: [...photos, { id: newId("photo"), attachmentId: attachment.id, caption: attachment.caption }] });
  };
  const update = (index: number, change: Partial<DocumentPhoto>) =>
    onChange({ ...document, photos: photos.map((photo, at) => (at === index ? { ...photo, ...change } : photo)) });
  return (
    <div className="structured-photos">
      <p className="muted"><T id="structured-editor.photos.limit" values={{ count: photos.length, max: block.maxPhotos }}>{"{count} of {max} photos"}</T></p>
      <ol className="structured-photo-list">
        {photos.map((photo, index) => (
          <li key={photo.id} className="structured-photo">
            {pictureUrls[photo.attachmentId] ? <img src={pictureUrls[photo.attachmentId]} alt={photo.caption || `Photo ${index + 1}`} /> : <span className="structured-photo-missing" />}
            <input aria-label={`Caption for photo ${index + 1}`} value={photo.caption} maxLength={300} disabled={!editable}
              onChange={(event) => update(index, { caption: event.target.value })} />
            <span>
              <Button variant="ghost" size="icon" aria-label={`Move photo ${index + 1} up`} disabled={!editable || index === 0}
                onClick={() => onChange({ ...document, photos: move(photos, index, -1) })}><ArrowUp size={14} aria-hidden /></Button>
              <Button variant="ghost" size="icon" aria-label={`Move photo ${index + 1} down`} disabled={!editable || index === photos.length - 1}
                onClick={() => onChange({ ...document, photos: move(photos, index, 1) })}><ArrowDown size={14} aria-hidden /></Button>
              <Button variant="destructive-ghost" size="icon" aria-label={`Remove photo ${index + 1}`} disabled={!editable}
                onClick={() => onChange({ ...document, photos: photos.filter((_, at) => at !== index) })}><Trash2 size={14} aria-hidden /></Button>
            </span>
          </li>
        ))}
      </ol>
      {available.length > 0 && (
        <div className="structured-photo-picker">
          <h4><T id="structured-editor.photos.from-event">From the event's photos</T></h4>
          <ul>
            {available.map((one) => (
              <li key={one.id}>
                <button type="button" disabled={!editable || full} aria-label={`Add photo ${one.caption || one.fileName}`} onClick={() => add(one)}>
                  {one.urls.thumb ? <img src={one.urls.thumb} alt="" /> : one.fileName}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button variant="outline" disabled={!editable || full || uploading} onClick={() => fileInput.current?.click()}>
        <ImagePlus size={14} aria-hidden />{uploading ? <T id="structured-editor.photos.uploading">Uploading…</T> : <T id="structured-editor.photos.upload">Upload photos</T>}
      </Button>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="Upload photos"
        onChange={async (event) => {
          const files = [...(event.target.files ?? [])].slice(0, block.maxPhotos - photos.length);
          event.target.value = "";
          if (!files.length) return;
          setUploading(true);
          try {
            let next = photos;
            const urls: Record<string, string> = {};
            for (const file of files) {
              const uploaded = await uploadPhoto(file, { area: "marketing", eventId: context.eventId, label: "" });
              const url = uploaded.urls.display ?? uploaded.urls.thumb;
              if (url) urls[uploaded.id] = url;
              next = [...next, { id: newId("photo"), attachmentId: uploaded.id, caption: "" }];
            }
            onPictures(urls);
            onChange({ ...document, photos: next });
            eventPhotos.reload();
          } catch (cause) {
            onError((cause as Error).message);
          } finally {
            setUploading(false);
          }
        }} />
    </div>
  );
}

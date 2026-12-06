import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from "lucide-react";
import { blockTitle, type BlockOf, type TemplateBlock } from "../../../shared/document-template";
import { beoPartLabels, changedBeoParts, type StructuredBeo } from "../../../shared/structured-beo";
import { beoPartsSchema, type BeoParts, type BeoProposalPart, type BeoTimelineRow, type StructuredDocument } from "../../../shared/structured-document";
import { formatBusinessDateTime } from "../../../shared/time";
import { T, useCopy } from "../../app/copy";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { Button, ErrorText, LoadingSkeleton } from "../../components/shared";
import { beoApi } from "../../services/beo";
import { putToStorage } from "../../services/attachments";
import { DownloadMenu } from "../documents/export/download-menu";
import { saveBlob } from "../documents/export/download";
import { beoFileName, type ExportFormat } from "../documents/export/file-names";
import type { DocImage } from "../documents/export/doc-model";
import { DocumentPreview } from "../documents/render/document-preview";
import { buildProposalModel } from "../documents/render/proposal-model";
import { loadPictures, renderInputOf, structuredFiles } from "../documents/render/structured-files";
import { CustomSections, FieldsEditor, PhotosEditor, type BlockProps } from "../sales/structured-editor/structured-editor";
import { RichView } from "../sales/structured-editor/rich-view";
import { useUploadError } from "../common/upload-error";
import "../sales/structured-editor/structured-editor.css";
import "./structured-beo.css";

// FLOW-521: the BEO in the structured editor. Built from the proposal and the
// event (Generate BEO on a structured proposal), with three kinds of values:
// Fields save to the event as in the proposal editor; Menu, Drinks, Staff and
// Setup come from the proposal, read-only until Override; custom sections,
// photos, the timeline and kitchen notes belong to this BEO. A newer proposal
// version shows "Proposal changed" and Review changes applies it (overrides
// kept). Save renders the PDF (FLOW-516's renderer, the BEO template's styles)
// into Documents with the document. Never a price (FLOW-143 AC2).

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const move = <Item,>(list: Item[], index: number, by: number) => {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + by, 0, item);
  return next;
};
const partsOf = (document: StructuredDocument): BeoParts => document.beo ?? beoPartsSchema.parse({});
const partOf: Partial<Record<BlockOf<"priced">["section"], BeoProposalPart>> = {
  catering_quote: "menu", drinks: "drinks", staffing: "staff", rentals: "setup",
};

export function StructuredBeoEditor({ eventId }: { eventId: string }) {
  const uploadError = useUploadError();
  const [data, setData] = useState<StructuredBeo | null>(null);
  const [document, setDocument] = useState<StructuredDocument | null>(null);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const [pictureUrls, setPictureUrls] = useState<Record<string, string>>({});
  const [pictures, setPictures] = useState<Map<string, DocImage>>(new Map());
  const dirtyRef = useRef(false);

  const load = useCallback((loaded: StructuredBeo) => {
    setData(loaded);
    setDocument(loaded.context.document);
    setPictureUrls(loaded.context.pictures);
    dirtyRef.current = false;
    setDirty(false);
  }, []);
  useEffect(() => {
    let live = true;
    beoApi.structured(eventId).then((loaded) => { if (live) load(loaded); }).catch((cause: Error) => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [eventId, load]);
  useEffect(() => {
    let live = true;
    void loadPictures(pictureUrls).then((loaded) => { if (live) setPictures(loaded); });
    return () => { live = false; };
  }, [pictureUrls]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const editable = Boolean(data?.canEdit && document && !saving);
  const change = (next: StructuredDocument) => {
    setDocument(next);
    dirtyRef.current = true;
    setDirty(true);
  };
  const setParts = (next: Partial<BeoParts>) => document && change({ ...document, beo: { ...partsOf(document), ...next } });
  // A field saved to the event: its values now.
  const refreshValues = useCallback(async () => {
    const latest = await beoApi.structured(eventId);
    setData((current) => current && { ...current, context: { ...current.context, values: latest.context.values, guestCount: latest.context.guestCount } });
    setDocument((current) => current && { ...current, values: latest.context.values });
  }, [eventId]);

  const changed = useMemo(() => changedBeoParts((data?.changedSinceApproval ?? []).map((one) => one.key)), [data]);
  const input = useMemo(() => (data && document ? { ...renderInputOf(data.context, document, pictures), changedParts: changed } : null), [data, document, pictures, changed]);
  const model = useMemo(() => (preview && input ? buildProposalModel(input) : null), [preview, input]);

  const exportFile = async (format: ExportFormat) => {
    if (!input || !data) return;
    const { docx, pdf } = await structuredFiles(input);
    saveBlob(format === "docx" ? docx : pdf, beoFileName(data.context.eventTitle, format));
  };
  const save = async () => {
    if (!input || !data || !document) return;
    setSaving(true);
    setError("");
    try {
      const { pdf } = await structuredFiles(input);
      const ticket = await beoApi.saveStart(eventId, { fileName: beoFileName(data.context.eventTitle, "pdf"), size: pdf.size });
      await putToStorage(ticket.url, ticket.headers, pdf);
      load(await beoApi.saveComplete(eventId, ticket.attachmentId, document));
    } catch (cause) {
      setError(uploadError(cause));
    } finally {
      setSaving(false);
    }
  };
  // Review changes (AC3): the newer version applied here, saved with Save.
  const review = async () => {
    if (!document || !data) return;
    setError("");
    try {
      const { document: next } = await beoApi.resync(eventId, document);
      change(next);
      setData({ ...data, proposalChanged: null });
    } catch (cause) {
      setError((cause as Error).message);
    }
  };

  if (error && !data) return <ErrorText message={error} />;
  if (!data || !document) return <LoadingSkeleton />;
  const parts = partsOf(document);

  if (preview)
    return (
      <div className="structured-preview">
        <div className="structured-preview-bar">
          <Button variant="outline" onClick={() => setPreview(false)}><ArrowLeft size={14} aria-hidden /><T id="structured-beo.preview.back">Back to editor</T></Button>
          <span className="muted"><T id="structured-beo.preview.note">Preview: exactly what the PDF contains.</T></span>
        </div>
        <DocumentPreview model={model} />
      </div>
    );

  const props: Omit<BlockProps, "block"> = {
    context: data.context, document, editable, onChange: change, onError: setError, onEventSaved: refreshValues,
    pictureUrls, onPictures: (more) => setPictureUrls((current) => ({ ...current, ...more })), customAllowed: true,
  };
  return (
    <div className="structured-editor structured-beo">
      <PageGrid pageKey="beo.structured">
        <Block id="head" name="Editor bar" h={4}>
          <div className="structured-editor-head">
            {parts.builtFrom && (
              <p className="structured-beo-banner" role="status">
                <T id="structured-beo.head.built-from" values={{ version: parts.builtFrom.versionNumber, title: data.context.proposalTitle }}>{"Built from Proposal v{version} ({title})"}</T>
              </p>
            )}
            <span className="structured-editor-state" role="status">
              {dirty ? <T id="structured-beo.head.unsaved">Unsaved changes</T> : <T id="structured-beo.head.saved">No unsaved changes</T>}
            </span>
            <div className="structured-editor-actions">
              <Button variant="outline" onClick={() => setPreview(true)}><T id="structured-beo.head.preview">Preview</T></Button>
              <DownloadMenu label={`${data.context.eventTitle} BEO`} onDownload={exportFile} />
              {data.canEdit && (
                <Button disabled={!editable || !dirty} onClick={() => void save()}>
                  {saving ? <T id="structured-beo.head.saving">Saving…</T> : <T id="structured-beo.head.save">Save</T>}
                </Button>
              )}
            </div>
          </div>
          <ErrorText message={error} />
        </Block>
        <Block id="notices" name="Proposal changed and changes since approval" h={6}>
          {data.proposalChanged && (
            <div role="status" className="warning-message structured-beo-changed">
              <strong><T id="structured-beo.proposal-changed.title" values={{ version: data.proposalChanged.versionNumber }}>{"Proposal changed (v{version})"}</T></strong>
              <ul>
                {data.proposalChanged.changes.map((one) => (
                  <li key={one.key}>{one.label}{one.key === "guests" && `: ${one.from || "—"} → ${one.to || "—"}`}</li>
                ))}
              </ul>
              <p className="muted"><T id="structured-beo.proposal-changed.keeps">Overridden sections, the timeline and custom sections are kept.</T></p>
              {data.canEdit && <Button disabled={!editable} onClick={() => void review()}><T id="structured-beo.proposal-changed.review">Review changes</T></Button>}
            </div>
          )}
          {data.changedSinceApproval.length > 0 && (
            <section className="structured-beo-approval" aria-label="Changed since approval">
              <h3><T id="structured-beo.approval.title">Changed since approval</T></h3>
              <ul>
                {data.changedSinceApproval.map((one) => (
                  <li key={one.key}>
                    <strong>{one.label}</strong> <small className="muted">{[one.changedBy, formatBusinessDateTime(new Date(one.changedAt))].filter(Boolean).join(" · ")}</small>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </Block>
        <Block id="sections" name="BEO sections" h={40}>
          <BeoColorKey />
          <div className="structured-editor-blocks">
            {data.context.template.content.blocks.map((block) => (
              <BeoBlock key={block.id} block={block} props={props} parts={parts} setParts={setParts} />
            ))}
          </div>
        </Block>
      </PageGrid>
    </div>
  );
}

function BeoColorKey() {
  const entries: [string, ReactNode][] = [
    ["fields", <T key="f" id="structured-beo.key.field">Field (saves to the event)</T>],
    ["proposal", <T key="p" id="structured-beo.key.proposal">From the proposal</T>],
    ["custom", <T key="c" id="structured-beo.key.custom">Custom section (this event only)</T>],
    ["photos", <T key="ph" id="structured-beo.key.photos">Photos</T>],
  ];
  return (
    <ul className="structured-key" aria-label="Colour key">
      {entries.map(([kind, label]) => <li key={kind}><span className={`structured-key-swatch structured-kind-${kind}`} aria-hidden />{label}</li>)}
    </ul>
  );
}

function BeoBlock({ block, props, parts, setParts }: {
  block: TemplateBlock;
  props: Omit<BlockProps, "block">;
  parts: BeoParts;
  setParts: (next: Partial<BeoParts>) => void;
}) {
  const kind = block.kind === "priced" ? "proposal" : block.kind;
  const frame = (children: ReactNode, title: ReactNode = blockTitle(block)) => (
    <section id={`block-${block.id}`} className={`structured-block structured-kind-${kind}`} aria-label={blockTitle(block)}>
      <h3>{title}</h3>
      {children}
    </section>
  );
  const { document, editable } = props;
  switch (block.kind) {
    case "fields":
      return frame(
        <>
          {block.fields.length > 0 && <FieldsEditor {...props} block={{ ...block, schedule: false }} />}
          {block.fields.length > 0 && (
            <dl className="structured-fields">
              <div className="structured-field">
                <dt><T id="structured-beo.summary.transportation">Transportation</T></dt>
                <dd><span className="structured-field-readonly">{parts.transportation || "—"} <small className="muted"><T id="structured-beo.summary.from-event">From the event</T></small></span></dd>
              </div>
              <div className="structured-field">
                <dt><T id="structured-beo.summary.components">Components</T></dt>
                <dd><input aria-label="Components" value={parts.components} maxLength={500} disabled={!editable} onChange={(event) => setParts({ components: event.target.value })} /></dd>
              </div>
            </dl>
          )}
          {block.schedule && <TimelineEditor rows={parts.timeline} editable={editable} onChange={(timeline) => setParts({ timeline })} />}
        </>,
      );
    case "priced": {
      const part = partOf[block.section];
      if (!part) return null;
      return frame(<ProposalPart part={part} props={props} parts={parts} setParts={setParts} />);
    }
    case "custom":
      return frame(<CustomSections document={document} editable={editable} onChange={props.onChange} priced={false} />);
    case "photos":
      return frame(<PhotosEditor {...props} block={block} />);
    case "locked":
      return frame(<RichView doc={block.content} values={props.context.values} />);
    case "page_break":
      return <hr id={`block-${block.id}`} className="structured-page-break" aria-label="Page break" />;
    case "team": case "breakdown":
      return null;
  }
}

// --- From the proposal (AC1, AC2) ----------------------------------------------------

function ProposalPart({ part, props, parts, setParts }: {
  part: BeoProposalPart;
  props: Omit<BlockProps, "block">;
  parts: BeoParts;
  setParts: (next: Partial<BeoParts>) => void;
}) {
  const { document, editable, onChange } = props;
  const overridden = parts.overridden.includes(part);
  const open = editable && overridden;
  const label = beoPartLabels[part];
  const head = (
    <div className="structured-beo-part-head">
      {overridden
        ? <span className="pill structured-beo-tag structured-beo-tag-overridden"><T id="structured-beo.part.overridden">Overridden</T></span>
        : <span className="pill pill--outline structured-beo-tag"><T id="structured-beo.part.from-proposal">From the proposal</T></span>}
      {editable && !overridden && (
        <Button variant="outline" aria-label={`Override ${label}`} onClick={() => setParts({ overridden: [...parts.overridden, part] })}>
          <T id="structured-beo.part.override">Override</T>
        </Button>
      )}
      {editable && overridden && (
        <Button variant="ghost" aria-label={`Use the proposal's ${label}`} onClick={() => setParts({ overridden: parts.overridden.filter((one) => one !== part) })}>
          <T id="structured-beo.part.use-proposal">Use the proposal's (next re-sync)</T>
        </Button>
      )}
    </div>
  );
  const text = (aria: string, value: string, set: (value: string) => void, max = 200) =>
    open ? <input aria-label={aria} value={value} maxLength={max} onChange={(event) => set(event.target.value)} /> : <span>{value || "—"}</span>;
  const number = (aria: string, value: number, set: (value: number) => void) =>
    open ? <input aria-label={aria} inputMode="decimal" className="qty-input" value={String(value)} onChange={(event) => { const n = Number(event.target.value); if (Number.isFinite(n) && n >= 0) set(n); }} /> : <span>{value}</span>;
  const tools = (aria: string, index: number, count: number, onMove: (by: number) => void, onRemove: () => void) => open && (
    <span className="priced-row-tools">
      <Button variant="ghost" size="icon" aria-label={`Move ${aria} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={12} aria-hidden /></Button>
      <Button variant="ghost" size="icon" aria-label={`Move ${aria} down`} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown size={12} aria-hidden /></Button>
      <Button variant="destructive-ghost" size="icon" aria-label={`Remove ${aria}`} onClick={onRemove}><Trash2 size={14} aria-hidden /></Button>
    </span>
  );

  if (part === "menu") {
    const catering = document.catering;
    const setMenu = (menuItems: StructuredDocument["catering"]["menuItems"]) => onChange({ ...document, catering: { ...catering, menuItems } });
    const groups = [...new Set(catering.menuItems.map((item) => item.group))];
    const guests = props.context.values.guestCount;
    return (
      <div className="structured-beo-part">
        {head}
        {guests && <p className="muted"><T id="structured-beo.menu.for-guests" values={{ guests }}>{"For {guests} guests"}</T></p>}
        {groups.length === 0 && catering.customItems.length === 0 && <p className="muted"><T id="structured-beo.menu.none">No menu items.</T></p>}
        {groups.map((group) => (
          <div key={group || "none"} className="structured-beo-group">
            <h4>{group || <T id="structured-beo.menu.other">Other</T>}</h4>
            <ol className="priced-list">
              {catering.menuItems.map((item, index) => item.group !== group ? null : (
                <li key={item.id} className="priced-row">
                  {text(`Menu item ${item.name}`, item.name, (name) => setMenu(catering.menuItems.map((one, at) => (at === index ? { ...one, name } : one))))}
                  {tools(item.name, index, catering.menuItems.length, (by) => setMenu(move(catering.menuItems, index, by)), () => setMenu(catering.menuItems.filter((_, at) => at !== index)))}
                </li>
              ))}
            </ol>
            {open && (
              <Button variant="ghost" onClick={() => setMenu([...catering.menuItems, { id: newId("menu"), recipeId: null, name: "New item", group }])}>
                <Plus size={14} aria-hidden /><T id="structured-beo.menu.add">Add menu item</T>
              </Button>
            )}
            <label className="structured-beo-kitchen">
              <span><T id="structured-beo.menu.kitchen-notes">Kitchen notes</T></span>
              <textarea aria-label={`Kitchen notes for ${group || "Other"}`} value={parts.kitchenNotes[group] ?? ""} maxLength={2000} disabled={!editable}
                onChange={(event) => setParts({ kitchenNotes: { ...parts.kitchenNotes, [group]: event.target.value } })} />
            </label>
          </div>
        ))}
        {catering.customItems.length > 0 && (
          <ol className="priced-list">
            {catering.customItems.map((item, index) => (
              <li key={item.id} className="priced-row">
                {text(`Custom item ${item.name}`, item.name, (name) => onChange({ ...document, catering: { ...catering, customItems: catering.customItems.map((one, at) => (at === index ? { ...one, name } : one)) } }))}
                {item.details && <small className="muted">{item.details}</small>}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  if (part === "drinks") {
    const setDrinks = (drinks: StructuredDocument["drinks"]) => onChange({ ...document, drinks });
    return (
      <div className="structured-beo-part">
        {head}
        {document.drinks.length === 0 && <p className="muted"><T id="structured-beo.drinks.none">No drinks.</T></p>}
        <ol className="drink-cards">
          {document.drinks.map((pack, index) => (
            <li key={pack.id} className="drink-card" aria-label={pack.name}>
              <div className="drink-card-head">
                {text(`Drink package ${index + 1} name`, pack.name, (name) => setDrinks(document.drinks.map((one, at) => (at === index ? { ...one, name } : one))))}
                {tools(pack.name, index, document.drinks.length, (by) => setDrinks(move(document.drinks, index, by)), () => setDrinks(document.drinks.filter((_, at) => at !== index)))}
              </div>
              <ul className="drink-lines" aria-label={`${pack.name} drinks`}>
                {pack.lines.map((line, at) => (
                  <li key={`${at}:${line}`}>
                    {text(`${pack.name} drink ${at + 1}`, line, (value) => setDrinks(document.drinks.map((one, i) => (i === index ? { ...one, lines: one.lines.map((l, j) => (j === at ? value : l)) } : one))))}
                    {open && <Button variant="destructive-ghost" size="icon" aria-label={`Remove ${line} from ${pack.name}`}
                      onClick={() => setDrinks(document.drinks.map((one, i) => (i === index ? { ...one, lines: one.lines.filter((_, j) => j !== at), lineRefs: one.lineRefs.filter((_, j) => j !== at) } : one)))}><Trash2 size={12} aria-hidden /></Button>}
                  </li>
                ))}
              </ul>
              {open && (
                <Button variant="ghost" onClick={() => setDrinks(document.drinks.map((one, i) => (i === index ? { ...one, lines: [...one.lines, "New drink"], lineRefs: [...one.lineRefs, ""] } : one)))}>
                  <Plus size={14} aria-hidden /><T id="structured-beo.drinks.add-line">Add drink</T>
                </Button>
              )}
            </li>
          ))}
        </ol>
      </div>
    );
  }

  if (part === "staff") {
    const setStaff = (staffing: StructuredDocument["staffing"]) => onChange({ ...document, staffing });
    return (
      <div className="structured-beo-part">
        {head}
        <table className="priced-table" aria-label="Staff">
          <thead><tr><th><T id="structured-beo.staff.position">Position</T></th><th><T id="structured-beo.staff.count"># of staff</T></th><th><T id="structured-beo.staff.hours">Hours</T></th><th /></tr></thead>
          <tbody>
            {document.staffing.map((line, index) => (
              <tr key={line.id}>
                <td>{text(`Position ${index + 1}`, line.position, (position) => setStaff(document.staffing.map((one, at) => (at === index ? { ...one, position } : one))))}</td>
                <td>{number(`Staff count for ${line.position}`, line.count, (count) => setStaff(document.staffing.map((one, at) => (at === index ? { ...one, count: Math.round(count) } : one))))}</td>
                <td>{number(`Hours for ${line.position}`, line.hours, (hours) => setStaff(document.staffing.map((one, at) => (at === index ? { ...one, hours } : one))))}</td>
                <td>{tools(line.position, index, document.staffing.length, (by) => setStaff(move(document.staffing, index, by)), () => setStaff(document.staffing.filter((_, at) => at !== index)))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {open && (
          <Button variant="ghost" onClick={() => setStaff([...document.staffing, { id: newId("staff"), position: "Staff", hourlyRateCents: 0, hours: 0, count: 1 }])}>
            <Plus size={14} aria-hidden /><T id="structured-beo.staff.add">Add staff line</T>
          </Button>
        )}
      </div>
    );
  }

  const setSetup = (rentals: StructuredDocument["rentals"]) => onChange({ ...document, rentals });
  return (
    <div className="structured-beo-part">
      {head}
      <table className="priced-table" aria-label="Setup / decor">
        <thead><tr><th><T id="structured-beo.setup.item">Item</T></th><th><T id="structured-beo.setup.details">Details</T></th><th><T id="structured-beo.setup.qty">Qty</T></th><th /></tr></thead>
        <tbody>
          {document.rentals.map((line, index) => (
            <tr key={line.id}>
              <td>{text(`Setup item ${index + 1}`, line.item, (item) => setSetup(document.rentals.map((one, at) => (at === index ? { ...one, item } : one))))}</td>
              <td>{text(`Details for ${line.item}`, line.details, (details) => setSetup(document.rentals.map((one, at) => (at === index ? { ...one, details } : one))), 500)}</td>
              <td>{number(`Quantity of ${line.item}`, line.quantity, (quantity) => setSetup(document.rentals.map((one, at) => (at === index ? { ...one, quantity } : one))))}</td>
              <td>{tools(line.item, index, document.rentals.length, (by) => setSetup(move(document.rentals, index, by)), () => setSetup(document.rentals.filter((_, at) => at !== index)))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {open && (
        <Button variant="ghost" onClick={() => setSetup([...document.rentals, { id: newId("setup"), itemId: null, item: "New item", details: "", category: "", unitPriceCents: 0, quantity: 1, source: "manual", generatedQuantity: null, associatedFrom: [] }])}>
          <Plus size={14} aria-hidden /><T id="structured-beo.setup.add">Add setup item</T>
        </Button>
      )}
    </div>
  );
}

// --- Timeline -------------------------------------------------------------------------

function TimelineEditor({ rows, editable, onChange }: { rows: BeoTimelineRow[]; editable: boolean; onChange: (rows: BeoTimelineRow[]) => void }) {
  const timePlaceholder = useCopy("structured-beo.timeline.time.placeholder", "6:00pm");
  const update = (index: number, change: Partial<BeoTimelineRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  return (
    <div className="structured-schedule structured-beo-timeline">
      <h4><T id="structured-beo.timeline.title">Timeline</T></h4>
      {rows.length === 0 && <p className="muted"><T id="structured-beo.timeline.none">No timeline rows yet.</T></p>}
      {rows.length > 0 && (
        <div className="structured-beo-timeline-head muted" aria-hidden>
          <span><T id="structured-beo.timeline.time">Time</T></span><span><T id="structured-beo.timeline.what">What happens</T></span><span><T id="structured-beo.timeline.who">Who / notes</T></span>
        </div>
      )}
      {rows.map((row, index) => (
        <div key={row.id} className="structured-beo-timeline-row">
          <input aria-label={`Time for timeline row ${index + 1}`} placeholder={timePlaceholder} data-copy-id="structured-beo.timeline.time.placeholder" value={row.time} maxLength={60} disabled={!editable} onChange={(event) => update(index, { time: event.target.value })} />
          <input aria-label={`What happens in timeline row ${index + 1}`} value={row.what} maxLength={500} disabled={!editable} onChange={(event) => update(index, { what: event.target.value })} />
          <input aria-label={`Who or notes for timeline row ${index + 1}`} value={row.who} maxLength={300} disabled={!editable} onChange={(event) => update(index, { who: event.target.value })} />
          <Button variant="ghost" size="icon" aria-label={`Move timeline row ${index + 1} up`} disabled={!editable || index === 0} onClick={() => onChange(move(rows, index, -1))}><ArrowUp size={14} aria-hidden /></Button>
          <Button variant="ghost" size="icon" aria-label={`Move timeline row ${index + 1} down`} disabled={!editable || index === rows.length - 1} onClick={() => onChange(move(rows, index, 1))}><ArrowDown size={14} aria-hidden /></Button>
          <Button variant="destructive-ghost" size="icon" aria-label={`Remove timeline row ${index + 1}`} disabled={!editable} onClick={() => onChange(rows.filter((_, at) => at !== index))}><Trash2 size={14} aria-hidden /></Button>
        </div>
      ))}
      <Button variant="outline" disabled={!editable || rows.length >= 100} onClick={() => onChange([...rows, { id: newId("timeline"), time: "", what: "", who: "" }])}>
        <Plus size={14} aria-hidden /><T id="structured-beo.timeline.add">Add timeline row</T>
      </Button>
    </div>
  );
}

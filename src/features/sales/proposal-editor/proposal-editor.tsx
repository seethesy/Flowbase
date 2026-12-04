import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import { DOCX_TYPE, EDIT_LOCK_RENEW_SECONDS, proposalPath, proposalUploadRefusal, uploadableProposalStages, type ProposalDetail, type ProposalEditLock, type ProposalVersion } from "../../../../shared/proposals";
import { formatBusinessDateTime } from "../../../../shared/time";
import { useResource } from "../../../app/useResource";
import { usePermissions } from "../../../app/permissions";
import { queryClient } from "../../../app/queryClient";
import { T } from "../../../app/copy";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { Button, ConfirmationDialog, EmptyState, ErrorText, LoadingSkeleton, PageHeader } from "../../../components/shared";
import { proposalsApi, uploadProposalVersion } from "../../../services/proposals";
import { useUploadError } from "../../common/upload-error";
import { readDocx } from "../../documents/export/docx-reader";
import { writeDocx } from "../../documents/export/docx-writer";
import { fetchFile } from "../../documents/export/download";
import { documentExtensions, headerExtensions } from "./extensions";
import { EditorToolbar } from "./editor-toolbar";
import { clearDraft, draftKey, readDraft, writeDraft, type LocalDraft } from "./local-draft";
import { modelToTiptap, tiptapToModel, tiptapToParagraphs } from "./tiptap-doc";
import { StructuredEditor } from "../structured-editor/structured-editor";
import "./proposal-editor.css";

// FLOW-401: edit a proposal inside Flowbase. Its current .docx opens in a
// document editor; Save writes a .docx (FLOW-402's writer) and uploads it as a
// new version through the normal upload, so history, approval, stage automation
// and the change log behave as for an upload. Changes are kept on this device as
// they are typed (AC3), and one person edits at a time (AC4).

export function ProposalEditorPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const { actor, can } = usePermissions();
  const detail = useResource(["proposal", id], () => proposalsApi.get(id));
  const version = detail.data?.versions.find((one) => one.current);
  // FLOW-517: New from template, or a version made in the structured editor,
  // opens the structured editor; a Word version keeps the FLOW-401 editor.
  const fresh = params.get("new") === "template";
  if (fresh || version?.structured)
    return (
      <>
        <PageHeader pageKey="proposals.editor"
          title={detail.data ? <T id="proposal-editor.page.title" values={{ title: detail.data.title }}>{"Edit {title}"}</T> : <T id="proposal-editor.page.loading-title">Edit proposal</T>}
          subtitle={fresh
            ? <T id="structured-editor.page.subtitle-new">From the default proposal template. Saving makes a new version.</T>
            : version ? <T id="proposal-editor.page.subtitle" values={{ number: version.number }}>{"From version {number}. Saving makes a new version."}</T> : undefined}>
          {detail.data && (
            <Button variant="outline" asChild>
              <Link to={proposalPath(id)}><T id="proposal-editor.page.back">Back to the proposal</T></Link>
            </Button>
          )}
        </PageHeader>
        <PageGrid pageKey="proposals.editor">
          <Block id="document" name="Document" h={30}>
            {detail.error ? <ErrorText message={detail.error} />
              : !detail.data ? <LoadingSkeleton />
              : !can("proposals.write") ? <p role="alert"><T id="proposal-editor.page.no-access">You can't edit proposals.</T></p>
              : !(uploadableProposalStages as readonly string[]).includes(detail.data.stage) ? <p role="alert">{proposalUploadRefusal(detail.data.stage)}</p>
              : <StructuredEditor key={`${fresh}-${version?.id ?? "none"}`} proposalId={id} fresh={fresh} userId={actor?.userId ?? "anonymous"} />}
          </Block>
        </PageGrid>
      </>
    );
  return (
    <>
      <PageHeader pageKey="proposals.editor"
        title={detail.data ? <T id="proposal-editor.page.title" values={{ title: detail.data.title }}>{"Edit {title}"}</T> : <T id="proposal-editor.page.loading-title">Edit proposal</T>}
        subtitle={version ? <T id="proposal-editor.page.subtitle" values={{ number: version.number }}>{"From version {number}. Saving makes a new version."}</T> : undefined}>
        {detail.data && (
          <Button variant="outline" asChild>
            <Link to={proposalPath(id)}><T id="proposal-editor.page.back">Back to the proposal</T></Link>
          </Button>
        )}
      </PageHeader>
      <PageGrid pageKey="proposals.editor">
        <Block id="document" name="Document" h={30}>
          {detail.error ? <ErrorText message={detail.error} />
            : !detail.data ? <LoadingSkeleton />
            : !can("proposals.write") ? <p role="alert"><T id="proposal-editor.page.no-access">You can't edit proposals.</T></p>
            : !version ? <EmptyState title={<T id="proposal-editor.page.no-version">Nothing to edit yet</T>}
                description={<T id="proposal-editor.page.no-version-hint">Upload a version of this proposal first.</T>} />
            // FLOW-443: a PDF-only version has no Word file to edit.
            : !version.docx ? <EmptyState title={<T id="proposal-editor.page.pdf-only">This version is a PDF</T>}
                description={<T id="proposal-editor.page.pdf-only-hint">Only a Word (.docx) version can be edited in Flowbase. Upload a .docx version to edit it here.</T>} />
            : <ProposalEditor key={version.id} proposal={detail.data} version={version} docx={version.docx} userId={actor?.userId ?? "anonymous"} />}
        </Block>
      </PageGrid>
    </>
  );
}

type Loaded = { warnings: string[] };
type LockState = { status: "pending" } | { status: "mine" } | { status: "held"; lock: ProposalEditLock } | { status: "lost"; lock: ProposalEditLock } | { status: "refused"; message: string };

function ProposalEditor({ proposal, version, docx, userId }: { proposal: ProposalDetail; version: ProposalVersion; docx: NonNullable<ProposalVersion["docx"]>; userId: string }) {
  const navigate = useNavigate();
  const uploadError = useUploadError();
  const key = draftKey(userId, proposal.id, version.id);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [lock, setLock] = useState<LockState>({ status: "pending" });
  const [offer, setOffer] = useState<LocalDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmTakeOver, setConfirmTakeOver] = useState(false);
  const [active, setActive] = useState<"body" | "header" | "footer">("body");
  const dirtyRef = useRef(false);
  const ready = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editors = useRef<{ body: Editor | null; header: Editor | null; footer: Editor | null }>({ body: null, header: null, footer: null });

  // Each change marks the work unsaved and keeps it on this device (AC3).
  const changed = useCallback(() => {
    if (!ready.current) return;
    dirtyRef.current = true;
    setDirty(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { body, header, footer } = editors.current;
      if (body && header && footer) writeDraft(key, { body: body.getJSON(), header: header.getJSON(), footer: footer.getJSON() });
    }, 600);
  }, [key]);
  const editorProps = (label: string) => ({ attributes: { class: "doc-editor-content", role: "textbox", "aria-multiline": "true", "aria-label": label } });
  const body = useEditor({ extensions: documentExtensions, editable: false, immediatelyRender: true, editorProps: editorProps("Proposal document"),
    onUpdate: changed, onFocus: () => setActive("body") });
  const header = useEditor({ extensions: headerExtensions, editable: false, immediatelyRender: true, editorProps: editorProps("Header"),
    onUpdate: changed, onFocus: () => setActive("header") });
  const footer = useEditor({ extensions: headerExtensions, editable: false, immediatelyRender: true, editorProps: editorProps("Footer"),
    onUpdate: changed, onFocus: () => setActive("footer") });
  editors.current = { body, header, footer };

  const fill = useCallback((content: { body: JSONContent; header: JSONContent; footer: JSONContent }) => {
    ready.current = false;
    body?.commands.setContent(content.body, { emitUpdate: false });
    header?.commands.setContent(content.header, { emitUpdate: false });
    footer?.commands.setContent(content.footer, { emitUpdate: false });
    ready.current = true;
  }, [body, header, footer]);

  // Open the current version's .docx and offer a draft left on this device.
  useEffect(() => {
    let live = true;
    fetchFile(docx.url)
      .then(readDocx)
      .then(({ model, warnings }) => {
        if (!live) return;
        fill({ body: modelToTiptap(model.body), header: modelToTiptap(model.header), footer: modelToTiptap(model.footer) });
        setLoaded({ warnings });
        setOffer(readDraft(key));
      })
      .catch((cause) => { if (live) setError((cause as Error).message); });
    return () => { live = false; };
  }, [docx.url, key, fill]);

  // One editor at a time (AC4): take the lock, renew it while open, free it on leaving.
  const take = useCallback(async (takeOver: boolean) => {
    try {
      const result = await proposalsApi.editLock(proposal.id, takeOver);
      setLock(result.mine ? { status: "mine" } : { status: "held", lock: result });
    } catch (cause) {
      setLock({ status: "refused", message: (cause as Error).message });
    }
  }, [proposal.id]);
  useEffect(() => { void take(false); }, [take]);
  const mine = lock.status === "mine";
  useEffect(() => {
    if (!mine) return;
    const renew = setInterval(() => {
      proposalsApi.editLock(proposal.id, false)
        .then((result) => { if (!result.mine) setLock({ status: "lost", lock: result }); })
        .catch(() => { /* the next renewal tries again */ });
    }, EDIT_LOCK_RENEW_SECONDS * 1000);
    return () => {
      clearInterval(renew);
      void proposalsApi.releaseEditLock(proposal.id).catch(() => undefined);
    };
  }, [mine, proposal.id]);

  const editable = mine && !!loaded && !saving;
  useEffect(() => {
    for (const editor of [body, header, footer]) editor?.setEditable(editable, false);
  }, [editable, body, header, footer]);

  // Leaving with unsaved changes warns (the draft stays on this device).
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

  const save = async () => {
    if (!body || !header || !footer) return;
    setSaving(true);
    setError("");
    try {
      const blob = await writeDocx({ body: tiptapToModel(body.getJSON()), header: tiptapToParagraphs(header.getJSON()), footer: tiptapToParagraphs(footer.getJSON()) });
      const name = docx.fileName.toLowerCase().endsWith(".docx") ? docx.fileName : `${proposal.title}.docx`;
      await uploadProposalVersion(proposal.id, [new File([blob], name, { type: DOCX_TYPE })]);
      clearTimeout(timer.current);
      clearDraft(key);
      dirtyRef.current = false;
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["proposal", proposal.id] });
      navigate(proposalPath(proposal.id));
    } catch (cause) {
      setError(uploadError(cause));
    } finally {
      setSaving(false);
    }
  };

  const current = active === "header" ? header : active === "footer" ? footer : body;
  return (
    <div className="doc-editor">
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
      {loaded && loaded.warnings.length > 0 && (
        <div role="status" className="warning-message doc-editor-warnings">
          <p><T id="proposal-editor.warnings.intro">Some formatting in this file can't be edited here and will be simplified when you save. The current version stays as it is.</T></p>
          <ul>{loaded.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      )}
      {offer && editable && (
        <div role="status" className="doc-editor-draft">
          <T id="proposal-editor.draft.offer" values={{ at: formatBusinessDateTime(new Date(offer.savedAt)) }}>{"You have unsaved changes from {at} on this device."}</T>{" "}
          <Button onClick={() => { fill(offer); setOffer(null); dirtyRef.current = true; setDirty(true); }}><T id="proposal-editor.draft.restore">Restore them</T></Button>
          <Button variant="ghost" onClick={() => { clearDraft(key); setOffer(null); }}><T id="proposal-editor.draft.discard">Discard</T></Button>
        </div>
      )}
      <ErrorText message={error} />
      <div className="doc-editor-bar">
        <EditorToolbar editor={current} isBody={active === "body"} disabled={!editable} onError={setError} />
        <span className="doc-editor-save">
          {dirty && <small className="muted"><T id="proposal-editor.save.unsaved">Unsaved changes, kept on this device</T></small>}
          <Button disabled={!editable || !dirty} onClick={() => void save()}>
            {saving ? <T id="proposal-editor.save.saving">Saving…</T> : <T id="proposal-editor.save.save">Save as new version</T>}
          </Button>
        </span>
      </div>
      {!loaded && !error && <LoadingSkeleton />}
      <div className="doc-page" hidden={!loaded}>
        <div className="doc-page-header" aria-label="Header"><EditorContent editor={header} /></div>
        <EditorContent editor={body} />
        <div className="doc-page-footer" aria-label="Footer"><EditorContent editor={footer} /></div>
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

import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Pin, PinOff, Undo2, X } from "lucide-react";
import type { NoteDocSummary } from "../../../shared/notes";
import { formatBusinessDateTime } from "../../../shared/time";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { T, useCopy } from "../../app/copy";
import { useResource } from "../../app/useResource";
import { queryClient } from "../../app/queryClient";
import { Button, EmptyState, ErrorText, LoadingSkeleton, PageHeader, Section } from "../../components/shared";
import { notesApi } from "../../services/notes";
import { NoteBody, PinnedNotesCard } from "./note-doc";

// Notes (FLOW-355/356): the Notes tab on Staffing, Marketing and Documents
// (the same list of every notes doc, pinned first), a doc's full page, and the
// pages that carry the pinned Notes card.

const UNDO_MS = 10_000;
export type NotesHeading = "staffing" | "marketing" | "documents";
const headingNames: Record<NotesHeading, ReactNode> = {
  staffing: <T id="notes.list.eyebrow.staffing">Staffing</T>,
  marketing: <T id="notes.list.eyebrow.marketing">Marketing</T>,
  documents: <T id="notes.list.eyebrow.documents">Documents</T>,
};

// Every notes screen reads the same data, so a change on one tab shows on the
// others (FLOW-356 AC2).
const refreshNotes = () => queryClient.invalidateQueries({ queryKey: ["notes"] });

// The pinned doc as a page block (FLOW-355 AC4).
export function PinnedNoteBlock() {
  return (
    <Section title={<T id="notes.pinned-card.title">Notes</T>}>
      <PinnedNotesCard />
    </Section>
  );
}

function NoteRow({ note, onDeleted }: { note: NoteDocSummary; onDeleted: (note: NoteDocSummary) => void }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const act = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
      await refreshNotes();
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  return (
    <li className="notes-list__row" aria-label={note.title} data-pinned={note.pinned || undefined}>
      <div className="notes-list__main">
        {renaming === null ? (
          <Link to={`/notes/${note.id}`} className="notes-list__title">{note.title}</Link>
        ) : (
          <form
            className="notes-list__rename"
            onSubmit={(event) => {
              event.preventDefault();
              void act(() => notesApi.rename(note.id, renaming.trim())).then(() => setRenaming(null));
            }}
          >
            <input aria-label={`New title for ${note.title}`} value={renaming} maxLength={200} autoFocus onChange={(event) => setRenaming(event.target.value)} />
            <Button type="submit" disabled={!renaming.trim()}><T id="notes.list.save-title">Save</T></Button>
            <Button type="button" variant="ghost" onClick={() => setRenaming(null)}><T id="notes.list.cancel">Cancel</T></Button>
          </form>
        )}
        {note.pinned && <span className="status-pill"><T id="notes.list.pinned">Pinned</T></span>}
        <small className="muted">
          <T id="notes.list.edited" values={{ name: note.updatedBy ?? "—", when: formatBusinessDateTime(note.updatedAt) }}>{"Last edited by {name}, {when}"}</T>
        </small>
      </div>
      {note.canEdit && renaming === null && (
        <div className="notes-list__actions">
          <Button variant="ghost" onClick={() => setRenaming(note.title)}><T id="notes.list.rename">Rename</T></Button>
          {note.pinned ? (
            <Button variant="ghost" onClick={() => void act(() => notesApi.unpin(note.id))}>
              <PinOff size={14} /> <T id="notes.list.unpin">Unpin</T>
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => void act(() => notesApi.pin(note.id))}>
              <Pin size={14} /> <T id="notes.list.pin">Pin</T>
            </Button>
          )}
          <Button variant="ghost" onClick={() => void act(async () => { await notesApi.archive(note.id); onDeleted(note); })}>
            <T id="notes.list.delete">Delete</T>
          </Button>
        </div>
      )}
      <ErrorText message={error} />
    </li>
  );
}

// The Notes tab (FLOW-356): the same list on all three headings.
export function NotesListPage({ heading }: { heading: NotesHeading }) {
  const notes = useResource(["notes", "list"], notesApi.list);
  const newTitle = useCopy("notes.list.new-title.placeholder", "New note title");
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState<NoteDocSummary | null>(null);
  useEffect(() => {
    if (!deleted) return;
    const timer = window.setTimeout(() => setDeleted(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [deleted]);
  const create = async () => {
    setError("");
    try {
      const doc = await notesApi.create(title.trim());
      setTitle("");
      await refreshNotes();
      navigate(`/notes/${doc.id}`);
    } catch (cause) {
      setError((cause as Error).message);
    }
  };
  return (
    <>
      <PageHeader
        pageKey="notes.list"
        eyebrow={headingNames[heading]}
        title={<T id="notes.list.title">Notes</T>}
        subtitle={<T id="notes.list.subtitle">Every notes doc. The pinned one shows in the Notes cards.</T>}
      />
      {/* One layout for the three tabs: they show the same list. */}
      <PageGrid pageKey="notes.list">
        <Block id="notes-list" name="Notes" h={20}>
          <section className="panel notes-list">
            <form
              className="notes-list__new"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <input aria-label={newTitle} placeholder={newTitle} data-copy-id="notes.list.new-title.placeholder" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
              <Button type="submit" disabled={!title.trim()}><T id="notes.list.new">New note</T></Button>
            </form>
            <ErrorText message={notes.error || error} />
            {!notes.data && !notes.error && <LoadingSkeleton />}
            {notes.data && !notes.data.length && (
              <EmptyState title={<T id="notes.list.empty">No notes yet</T>} description={<T id="notes.list.empty-description">Create one above, or add a Note to a page in live edit.</T>} />
            )}
            {notes.data && notes.data.length > 0 && (
              <ul className="notes-list__rows" aria-label="Notes">
                {notes.data.map((note) => <NoteRow key={note.id} note={note} onDeleted={setDeleted} />)}
              </ul>
            )}
          </section>
        </Block>
      </PageGrid>
      {deleted && (
        <div role="status" className="toast undo-toast">
          <span><T id="notes.list.deleted" values={{ title: deleted.title }}>{"Deleted {title}."}</T></span>
          <button
            type="button"
            className="undo-toast__undo"
            onClick={() => void notesApi.restore(deleted.id).then(refreshNotes).then(() => setDeleted(null))}
          >
            <Undo2 size={14} />
            <T id="notes.list.undo">Undo</T>
          </button>
          <button type="button" aria-label="Dismiss" className="undo-toast__close" onClick={() => setDeleted(null)}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}

// A doc's full page (FLOW-355), with the same permissions as on its page.
export function NoteDocPage() {
  const { id = "" } = useParams();
  const note = useResource(["notes", "doc", id], () => notesApi.get(id));
  return (
    <>
      <PageHeader pageKey="notes.doc" eyebrow={<T id="notes.doc.eyebrow">Notes</T>} title={note.data?.title ?? <T id="notes.doc.loading">Note</T>} />
      <PageGrid pageKey="notes.doc">
        <Block id="note" name="Note" h={24}>
          <section className="panel note-doc-page">
            <ErrorText message={note.error} />
            {!note.data && !note.error && <LoadingSkeleton />}
            {note.data && (
              <>
                {note.data.pinned && <span className="status-pill"><T id="notes.list.pinned">Pinned</T></span>}
                <NoteBody doc={note.data} onSaved={note.replace} />
              </>
            )}
          </section>
        </Block>
      </PageGrid>
    </>
  );
}

// Staffing › Schedule (FLOW-355): the pinned Notes card until the schedule
// itself is built (FLOW-410 adds its blocks to this page).
export function StaffingSchedulePage() {
  return (
    <>
      <PageHeader pageKey="staffing.schedule" eyebrow={<T id="notes.schedule.eyebrow">Staffing</T>} title={<T id="notes.schedule.title">Schedule</T>} />
      <PageGrid pageKey="staffing.schedule">
        <Block id="pinned-note" name="Notes" h={12}><PinnedNoteBlock /></Block>
      </PageGrid>
    </>
  );
}

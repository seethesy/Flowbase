import { useEffect, useLayoutEffect, useState } from "react";
import { useUnsavedEdits } from "../unsavedEdits";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { useBlocker } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { Pencil, RotateCcw } from "lucide-react";
import { COPY_MAX_LENGTH, placeholderError, placeholderNames, placeholdersMatch } from "../../../shared/copy";
import { WordingEditor } from "./wording-editor";
import type { OrphanAction, Orphans } from "../../../shared/live-edit-orphans";
import { Button } from "../../components/ui/button";
import {
  COPY_ORPHANS_QUERY_KEY,
  COPY_QUERY_KEY,
  copyApi,
  copyDefaults,
  layoutQueryKey,
  layoutStyleProblems,
  pendingCount,
  pendingProblems,
  useLiveEdit,
  type EditorTarget,
} from "../copy";
import { ErrorText } from "../../components/shared";

// The admin's live text editing chrome (FLOW-240): the header pencil, Save and
// Cancel, the inline editor and the leave-page guard. Its own wording is not
// wrapped in <T>: in edit mode a click on it would open the editor instead of
// saving. The lint rule (FLOW-244) does not cover src/app.

// Header: the pencil for copy.edit; in edit mode, Save and Cancel instead.
export function LiveEditControls() {
  const live = useLiveEdit();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  if (!live.canEdit) return null;
  if (!live.editing)
    return (
      <button
        type="button"
        className="live-edit-toggle"
        aria-label="Edit screen text"
        title="Edit screen text"
        onClick={() => live.setEditing(true)}
      >
        <Pencil size={17} />
      </button>
    );
  const count = pendingCount(live);
  const invalid = pendingProblems(live.pending).length > 0 || layoutStyleProblems(live.layoutPending).length > 0;
  return (
    <div className="live-edit-controls" role="group" aria-label="Editing screen text">
      {error && (
        <span role="alert" className="error-message">
          {error}
        </span>
      )}
      <Button
        disabled={!count || invalid || saving}
        onClick={async () => {
          setError("");
          setSaving(true);
          try {
            await live.save();
            live.setEditing(false);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? "Saving…" : "Save"}
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          setError("");
          live.cancel();
        }}
      >
        Cancel
      </Button>
    </div>
  );
}

// The editor, the input-placeholder click handler and the navigation guard.
export function LiveEditLayer() {
  const live = useLiveEdit();
  const { editing, open } = live;
  // Inputs with a useCopy placeholder: a click edits the placeholder. The body
  // class outlines them, drawers included.
  useEffect(() => {
    if (!editing) return;
    document.body.classList.add("live-editing");
    const click = (event: globalThis.MouseEvent) => {
      const element = (event.target as HTMLElement | null)?.closest?.(
        "input[data-copy-id], textarea[data-copy-id]",
      ) as HTMLElement | null;
      if (!element) return;
      const id = element.dataset.copyId ?? "";
      const defaultText = copyDefaults.get(id);
      if (defaultText === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      open({ id, defaultText, placeholders: placeholderNames(defaultText), anchor: element });
    };
    document.addEventListener("click", click, true);
    return () => {
      document.body.classList.remove("live-editing");
      document.removeEventListener("click", click, true);
    };
  }, [editing, open]);
  return (
    <>
      {live.editing && live.target && <CopyEditor key={live.target.id} target={live.target} />}
      {live.editing && <OrphanNotice />}
      {/* Mounted only in edit mode: useBlocker needs the app's data router. */}
      {live.editing && <LeaveGuard />}
    </>
  );
}

// One wording key's text in the editor: the chip box (FLOW-457), its checks,
// the stale-override note and Use original.
function WordingField({
  id,
  defaultText,
  label,
  autoFocus,
}: {
  id: string;
  defaultText: string;
  label: string;
  autoFocus?: boolean;
}) {
  const live = useLiveEdit();
  const placeholders = placeholderNames(defaultText);
  const pending = live.pending[id];
  const saved = live.overrides[id];
  const [draft, setDraft] = useState(() => (pending ? (pending.text ?? defaultText) : (saved ?? defaultText)));
  const errorId = `live-copy-error-${id.replace(/[^a-z0-9-]/gi, "-")}`;
  const error = placeholderError(placeholders, draft) ?? (draft.length > COPY_MAX_LENGTH ? `Keep the text under ${COPY_MAX_LENGTH} characters` : null);
  const resettable = saved !== undefined || (pending?.text ?? null) !== null;
  const update = (text: string) => {
    setDraft(text);
    live.stage(id, text, defaultText, placeholders);
  };
  return (
    <div className="live-copy-field">
      {label !== "Text" && <span className="live-copy-field-label">{label}</span>}
      <WordingEditor
        value={draft}
        allowed={placeholders}
        label={label}
        invalid={Boolean(error)}
        describedBy={error ? errorId : undefined}
        autoFocus={autoFocus}
        onChange={update}
      />
      {error && (
        <p id={errorId} className="live-copy-error" role="alert">
          {error}
        </p>
      )}
      {!draft.trim() && <p className="live-copy-error" role="alert">The text can't be empty</p>}
      {saved !== undefined && !pending && !placeholdersMatch(defaultText, saved) && (
        <p className="live-copy-stale-note">
          {`This text was saved for an older version of the screen, so the original shows. Update it to use only ${
            placeholders.length ? placeholders.map((name) => `{${name}}`).join(", ") : "plain text"
          } to use it again.`}
        </p>
      )}
      {resettable && (
        <Button
          variant="ghost"
          className="live-copy-original"
          onClick={() => {
            setDraft(defaultText);
            live.stage(id, null, defaultText, placeholders);
          }}
        >
          <RotateCcw size={14} />
          Use original
        </Button>
      )}
    </div>
  );
}

function CopyEditor({ target }: { target: EditorTarget }) {
  const live = useLiveEdit();
  const [position, setPosition] = useState({ top: 0, left: 0 });
  // A plural's two forms side by side (FLOW-457); otherwise the one text.
  const forms = target.plural
    ? [
        { id: target.plural.one.id, defaultText: target.plural.one.defaultText, label: "One" },
        { id: target.plural.other.id, defaultText: target.plural.other.defaultText, label: "Other" },
      ]
    : [{ id: target.id, defaultText: target.defaultText, label: "Text" }];
  useLayoutEffect(() => {
    const place = () => {
      const rect = target.anchor.getBoundingClientRect();
      const width = Math.min(target.plural ? 560 : 360, window.innerWidth - 16);
      setPosition({
        top: Math.min(rect.bottom + 6, window.innerHeight - 260),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [target.anchor, target.plural]);
  // Inside a modal drawer the editor must sit in the drawer, or it can't take focus.
  const host = (target.anchor.closest("[role='dialog']") as HTMLElement | null) ?? document.body;
  return createPortal(
    <div
      className={`live-copy-editor${target.plural ? " live-copy-editor--plural" : ""}`}
      role="dialog"
      aria-label="Edit text"
      style={{ top: position.top, left: position.left }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") live.close();
      }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="live-copy-fields">
        {forms.map((form) => (
          <WordingField key={form.id} id={form.id} defaultText={form.defaultText} label={form.label} autoFocus={form.id === target.id} />
        ))}
      </div>
      <div className="live-copy-editor-actions">
        <small>{target.plural ? target.id.replace(/\.(one|other)$/, "") : target.id}</small>
        <Button variant="outline" onClick={() => live.close()}>
          Done
        </Button>
      </div>
    </div>,
    host,
  );
}

// Leaving a page (or the app) with unsaved edits: Save, Discard or Stay.
function LeaveGuard() {
  const live = useLiveEdit();
  const dirty = pendingCount(live) > 0;
  // A new app version waits for these to be saved (FLOW-325).
  useUnsavedEdits(dirty);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  const [error, setError] = useState("");
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  const blocked = blocker.state === "blocked";
  const invalid = pendingProblems(live.pending).length > 0 || layoutStyleProblems(live.layoutPending).length > 0;
  return (
    <Dialog.Root open={blocked} onOpenChange={(open) => !open && blocked && blocker.reset()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="live-edit-leave" aria-describedby="live-edit-leave-text">
          <Dialog.Title>Save your text changes?</Dialog.Title>
          <p id="live-edit-leave-text">
            You have unsaved text changes on this page. Save them before you leave, or discard them.
          </p>
          {invalid && <p className="live-copy-error">Fix the highlighted value or color before saving.</p>}
          <ErrorText message={error} />
          <div className="form-actions">
            <Button
              disabled={invalid}
              onClick={async () => {
                setError("");
                try {
                  await live.save();
                  if (blocker.state === "blocked") blocker.proceed();
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Save
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                // Discard drops the edits; edit mode stays on for the next page.
                live.cancel();
                live.setEditing(true);
                if (blocker.state === "blocked") blocker.proceed();
              }}
            >
              Discard
            </Button>
            <Button variant="ghost" onClick={() => blocker.state === "blocked" && blocker.reset()}>
              Stay
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Saved edits that no longer match a screen (FLOW-277): wording under a key no
// screen renders, and layout blocks or field cards a page no longer has. The
// Admin deletes each, or moves it to a key or id a screen has.
function OrphanNotice() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: COPY_ORPHANS_QUERY_KEY, queryFn: copyApi.orphans, retry: false });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const resolve = useMutation({
    mutationFn: copyApi.resolveOrphan,
    onSuccess: async (_result, action) => {
      setError("");
      await client.invalidateQueries({ queryKey: COPY_ORPHANS_QUERY_KEY });
      if (action.type === "copy") await client.invalidateQueries({ queryKey: COPY_QUERY_KEY });
      else await client.invalidateQueries({ queryKey: layoutQueryKey(action.pageKey) });
    },
    onError: (e) => setError((e as Error).message),
  });
  const orphans: Orphans | undefined = query.data;
  const count = orphans ? orphans.copy.length + orphans.blocks.length : 0;
  if (!count) return null;
  const act = (action: OrphanAction) => resolve.mutate(action);
  return (
    <div className="live-edit-orphans" role="region" aria-label="Saved edits that no longer match a screen">
      <button type="button" className="live-edit-orphans-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {count === 1 ? "1 saved edit no longer matches a screen" : `${count} saved edits no longer match a screen`}
      </button>
      {open && (
        <div className="live-edit-orphans-list">
          <ErrorText message={error} />
          <ul>
            {orphans!.copy.map((orphan) => (
              <OrphanRow
                key={`copy:${orphan.key}`}
                label={`"${orphan.text}"`}
                detail={orphan.key}
                moveLabel="New wording key"
                busy={resolve.isPending}
                onDelete={() => act({ action: "delete", type: "copy", key: orphan.key })}
                onMove={(to) => act({ action: "move", type: "copy", key: orphan.key, to })}
              />
            ))}
            {orphans!.blocks.map((orphan) => (
              <OrphanRow
                key={`block:${orphan.pageKey}/${orphan.id}`}
                label={orphan.kind === "fieldCard" ? `Field card ${orphan.id}` : `Block ${orphan.id}`}
                detail={orphan.pageKey}
                moveLabel="New block id"
                busy={resolve.isPending}
                onDelete={() => act({ action: "delete", type: "block", pageKey: orphan.pageKey, id: orphan.id })}
                onMove={(to) => act({ action: "move", type: "block", pageKey: orphan.pageKey, id: orphan.id, to })}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function OrphanRow({
  label,
  detail,
  moveLabel,
  busy,
  onDelete,
  onMove,
}: {
  label: string;
  detail: string;
  moveLabel: string;
  busy: boolean;
  onDelete: () => void;
  onMove: (to: string) => void;
}) {
  const [moving, setMoving] = useState(false);
  const [to, setTo] = useState("");
  return (
    <li>
      <span>
        <strong>{label}</strong> <small>{detail}</small>
      </span>
      {moving ? (
        <span className="live-edit-orphan-move">
          <input aria-label={moveLabel} value={to} placeholder="area.screen.element" onChange={(event) => setTo(event.target.value.trim())} />
          <Button disabled={!to || busy} onClick={() => onMove(to)}>
            Move
          </Button>
          <Button variant="ghost" onClick={() => setMoving(false)}>
            Cancel
          </Button>
        </span>
      ) : (
        <span className="live-edit-orphan-actions">
          <Button variant="outline" disabled={busy} onClick={() => setMoving(true)}>
            Move to key
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onDelete}>
            Delete
          </Button>
        </span>
      )}
    </li>
  );
}

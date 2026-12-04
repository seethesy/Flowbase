import { lazy, Suspense, useEffect, useState } from "react";
import { useUnsavedEdits } from "../unsavedEdits";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { Pencil } from "lucide-react";
import { placeholderNames } from "../../../shared/copy";
import type { OrphanAction, Orphans } from "../../../shared/live-edit-orphans";
import { Button } from "../../components/ui/button";
import {
  COPY_ORPHANS_QUERY_KEY,
  COPY_QUERY_KEY,
  copyApi,
  copyDefaults,
  EDIT_PAGE_SCOPE,
  layoutQueryKey,
  layoutStyleProblems,
  pendingCount,
  pendingProblems,
  useLiveEdit,
} from "../copy";
import { ErrorText } from "../../components/shared";
import { guardPage } from "./edit-guard";

// The wording editor loads with the first text the Admin opens (FLOW-457), so
// the app's first load stays under the chunk budget.
const CopyEditor = lazy(() => import("./copy-editor").then((module) => ({ default: module.CopyEditor })));

// The admin's live text editing chrome (FLOW-240): the header pencil, Save and
// Cancel, the inline editor and the leave-page guard. Its own wording is not
// wrapped in <T>: in edit mode a click on it would open the editor instead of
// saving. The lint rule (FLOW-244) does not cover src/app.

// Header: the round pencil button for Admins, named and titled "Edit page"
// (FLOW-482 brings the icon back after FLOW-455's label). In edit mode the
// editor shell's top bar takes over the header, with Save changes ▾ and
// Cancel (editor-shell.tsx).
export function LiveEditControls() {
  const live = useLiveEdit();
  if (!live.canEdit || live.editing) return null;
  return (
    <button type="button" className="live-edit-toggle" aria-label="Edit page" title="Edit page" onClick={() => live.setEditing(true)}>
      <Pencil size={16} aria-hidden="true" />
    </button>
  );
}

// The editor, the input-placeholder click handler and the navigation guard.
export function LiveEditLayer() {
  const live = useLiveEdit();
  const { editing, open } = live;
  // Inputs with a useCopy placeholder: a click edits the placeholder. The body
  // class outlines them, drawers included.
  const previewing = Boolean(live.previewRole);
  useEffect(() => {
    if (!editing || previewing) return;
    document.body.classList.add("live-editing");
    // FLOW-525: on the page a double click opens it (a click selects).
    const opener = (double: boolean) => (event: globalThis.MouseEvent) => {
      const element = (event.target as HTMLElement | null)?.closest?.(
        "input[data-copy-id], textarea[data-copy-id]",
      ) as HTMLElement | null;
      if (!element) return;
      const page = Boolean(element.closest(EDIT_PAGE_SCOPE)) && !element.closest("[role='dialog']");
      if (page !== double) return;
      const id = element.dataset.copyId ?? "";
      const defaultText = copyDefaults.get(id);
      if (defaultText === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      open({ id, defaultText, placeholders: placeholderNames(defaultText), anchor: element });
    };
    const click = opener(false);
    const dblclick = opener(true);
    document.addEventListener("click", click, true);
    document.addEventListener("dblclick", dblclick, true);
    // Nothing on the page acts while editing (FLOW-525).
    const unguard = guardPage();
    return () => {
      document.body.classList.remove("live-editing");
      document.removeEventListener("click", click, true);
      document.removeEventListener("dblclick", dblclick, true);
      unguard();
    };
  }, [editing, previewing, open]);
  return (
    <>
      {live.editing && live.target && (
        <Suspense fallback={null}>
          <CopyEditor key={live.target.id} target={live.target} />
        </Suspense>
      )}
      {/* Mounted only in edit mode: useBlocker needs the app's data router. */}
      {live.editing && <LeaveGuard />}
    </>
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
// Admin deletes each, or moves it to a key or id a screen has. In the Words
// panel (FLOW-466).
export function OrphanList() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: COPY_ORPHANS_QUERY_KEY, queryFn: copyApi.orphans, retry: false });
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
  const act = (action: OrphanAction) => resolve.mutate(action);
  return (
    <section className="live-edit-orphans" aria-label="Saved edits that no longer match a screen">
      <h5>{`Saved edits that no longer match a screen (${count})`}</h5>
      {!count ? (
        <p className="muted">Every saved edit matches a screen.</p>
      ) : (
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
    </section>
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

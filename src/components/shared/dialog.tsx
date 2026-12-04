import * as RadixDialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { T } from "../../app/copy";
import { Button } from "../ui/button";

// FLOW-537: the app's one dialog. Centered on screen over a scrim that dims
// the page, portaled to document.body on the dialog layer (--z-dialog, above
// the editor's dock and floating panels), sized to fit its content (sm 400px,
// md 560px, lg 720px) up to 85% of the screen height, then the body scrolls.
// Focus stays inside; Esc and a click on the scrim cancel (not for a
// destructive dialog, whose scrim does nothing); focus goes back to whatever
// opened it. Buttons sit on the right, a destructive action in the danger
// color (FLOW-526).

export type DialogSize = "sm" | "md" | "lg";
export type DialogTone = "default" | "danger";

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  actions,
  size = "sm",
  tone = "default",
  role = "dialog",
  className,
}: {
  open: boolean;
  // Esc, the scrim (unless destructive) and any Cancel button.
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  // The buttons, right-aligned under the body.
  actions?: ReactNode;
  size?: DialogSize;
  tone?: DialogTone;
  // "alertdialog" for a question that needs an answer (a confirm).
  role?: "dialog" | "alertdialog";
  className?: string;
}) {
  // What had focus when the dialog opened gets it back when it closes.
  const opener = useRef<HTMLElement | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && typeof document !== "undefined") opener.current = document.activeElement as HTMLElement | null;
  }
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="app-dialog-scrim" />
        <RadixDialog.Content
          role={role}
          className={`app-dialog app-dialog-${size}${className ? ` ${className}` : ""}`}
          data-tone={tone}
          {...(description ? {} : { "aria-describedby": undefined })}
          onPointerDownOutside={(event) => {
            if (tone === "danger") event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const back = opener.current;
            opener.current = null;
            if (back && back.isConnected && back !== document.body) back.focus();
          }}
        >
          <div className="app-dialog-head">
            <RadixDialog.Title className="app-dialog-title">{title}</RadixDialog.Title>
            {description && <RadixDialog.Description className="app-dialog-description">{description}</RadixDialog.Description>}
          </div>
          {children !== undefined && children !== null && children !== false && <div className="app-dialog-body">{children}</div>}
          {actions && <div className="app-dialog-actions">{actions}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

// ---- confirmDialog --------------------------------------------------------------
// A promise in place of window.confirm: true for the confirm button, false for
// Cancel, Esc or the scrim. One question shows at a time, in order.

export type ConfirmOptions = {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel?: ReactNode;
  cancelLabel?: ReactNode;
  // "danger" paints the confirm button in the danger color and ignores the scrim.
  tone?: DialogTone;
};
type Question = { id: number; options: ConfirmOptions; answer: (ok: boolean) => void };

let questions: Question[] = [];
let nextId = 0;
let hosts = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const id = (nextId += 1);
    questions = [...questions, {
      id,
      options,
      answer: (ok) => {
        questions = questions.filter((question) => question.id !== id);
        emit();
        resolve(ok);
      },
    }];
    // Outside the app (a screen rendered on its own) a host is made on demand.
    if (!hosts && typeof document !== "undefined") mountStandaloneHost();
    emit();
  });
}

let standalone: HTMLElement | null = null;
function mountStandaloneHost() {
  if (standalone?.isConnected) return;
  standalone = document.createElement("div");
  standalone.dataset.confirmHost = "";
  document.body.appendChild(standalone);
  createRoot(standalone).render(<ConfirmHost />);
}

// Draws the open question. Mounted once at the app's root (App.tsx).
export function ConfirmHost() {
  useEffect(() => {
    hosts += 1;
    return () => {
      hosts -= 1;
    };
  }, []);
  const list = useSyncExternalStore(subscribe, () => questions, () => questions);
  const question = list[0];
  // The question stays drawn while it closes, so its words don't blank out.
  const [shown, setShown] = useState<Question | undefined>(question);
  if (question && question !== shown) setShown(question);
  const current = question ?? shown;
  if (!current) return null;
  const { options } = current;
  const answer = (ok: boolean) => {
    if (question === current) current.answer(ok);
  };
  return (
    <Dialog
      open={Boolean(question)}
      onClose={() => answer(false)}
      role="alertdialog"
      size="sm"
      tone={options.tone}
      title={options.title}
      actions={<>
        <Button variant="outline" onClick={() => answer(false)}>
          {options.cancelLabel ?? <T id="shared.confirmation-dialog.cancel">Cancel</T>}
        </Button>
        <Button variant={options.tone === "danger" ? "destructive" : "default"} autoFocus onClick={() => answer(true)}>
          {options.confirmLabel ?? <T id="shared.confirmation-dialog.confirm">Confirm</T>}
        </Button>
      </>}
    >
      {options.body}
    </Dialog>
  );
}

// "Discard your unsaved changes?" (Edit mode on a record or proposal, FLOW-415).
export const discardChanges = () =>
  confirmDialog({
    title: <T id="shared.discard-changes.title">Discard your unsaved changes?</T>,
    confirmLabel: <T id="shared.discard-changes.discard">Discard</T>,
    cancelLabel: <T id="shared.discard-changes.keep-editing">Keep editing</T>,
    tone: "danger",
  });

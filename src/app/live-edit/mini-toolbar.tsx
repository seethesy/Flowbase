import { useEffect, useState, type ReactNode } from "react";
import { describeElement, type ElementKind, type ElementContext } from "./element-kinds";
import type { MiniAction } from "./editor-context";

// How long a new mini toolbar lets presses through to what is under it: the
// second click of a double-click (FLOW-525 words) lands on the page, never on
// one of its buttons.
export const MINI_TOOLBAR_ARMING_MS = 500;

// The selection's mini toolbar (FLOW-455): inside the selected element's
// top-left corner (FLOW-579, so it never covers the row bar above the row),
// its buttons by kind (a card: Edit, Move, Lock, Hide, Delete).
export function MiniToolbar({ name, actions, extra, kind, context }: { name: string; actions: MiniAction[]; extra?: ReactNode; kind?: ElementKind; context?: ElementContext }) {
  const shown = kind ? describeElement(kind, context).actions.flatMap((id) => actions.filter((action) => action.id === id)) : actions;
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), MINI_TOOLBAR_ARMING_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      className={`layout-mini-toolbar${armed ? "" : " is-arming"}`}
      role="toolbar"
      aria-label={`${name} tools`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {shown.map((action) => (
        <button
          key={action.id}
          type="button"
          className={`layout-mini-button${action.danger ? " is-danger" : ""}`}
          aria-label={action.name}
          aria-pressed={action.pressed === undefined ? undefined : action.pressed}
          title={action.disabled ?? action.label}
          disabled={Boolean(action.disabled)}
          onPointerDown={action.onPointerDown}
          onClick={(event) => action.onClick?.(event)}
        >
          {action.icon}
          <span>{action.label}</span>
        </button>
      ))}
      {(!kind || describeElement(kind, context).actions.includes("delete")) && extra}
    </div>
  );
}

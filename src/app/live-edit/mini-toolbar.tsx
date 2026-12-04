import type { ReactNode } from "react";
import { describeElement, type ElementKind, type ElementContext } from "./element-kinds";
import type { MiniAction } from "./editor-context";

// The selection's floating mini toolbar (FLOW-455): above the selected
// element, its buttons by kind (a card: Edit, Move, Lock, Hide, Delete).
export function MiniToolbar({ name, actions, extra, kind, context }: { name: string; actions: MiniAction[]; extra?: ReactNode; kind?: ElementKind; context?: ElementContext }) {
  const shown = kind ? describeElement(kind, context).actions.flatMap((id) => actions.filter((action) => action.id === id)) : actions;
  return (
    <div className="layout-mini-toolbar" role="toolbar" aria-label={`${name} tools`} onPointerDown={(event) => event.stopPropagation()}>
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

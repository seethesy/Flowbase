import { elementName } from "./element-kinds";
import { Suspense, useId, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { useEditor, useEditorOwner, type Selection, type SelectionKind } from "./editor-context";

// An element inside a page block that live edit can select (FLOW-480): a
// heading or static text, a button (a FLOW-432 row item), a filter bar or a
// layout-aware table. A press selects it as a block is selected (FLOW-455):
// an indigo outline, the breadcrumb under its block ("… › Proposals ›
// Proposals title"), Esc selects the block, and `chrome` (its mini toolbar
// and inspector tabs, loaded only then) shows while it is selected. Tab
// reaches it; Enter selects it.
//
// A press on a control inside still acts on the control (FLOW-455), with two
// exceptions per kind (`press`):
// - "select-first" (a button): the first press on a button that isn't
//   selected yet only selects it, unless it lands on its words (which open the
//   wording editor, as before); once selected it acts again.
// - "background" (a filter bar, a table): a press on a control inside (a
//   filter, a sort header, a row's button) acts on it without selecting.
// Small and always loaded: the chrome comes from the caller's lazy module.

export type SelectableProps = {
  selectionKey: string;
  kind: Exclude<SelectionKind, "block" | "box" | "row" | "cell">;
  // Its name in the breadcrumb and the inspector ("Proposals title").
  label: string;
  as?: "span" | "div";
  className?: string;
  style?: CSSProperties;
  press?: "pass" | "select-first" | "background";
  // The mini toolbar and inspector, while selected.
  chrome?: ReactNode;
  data?: Record<`data-${string}`, string | undefined>;
  children: ReactNode;
};

const CONTROLS = "input, textarea, select, button, a, [contenteditable='true'], [role='button'], [role='separator'], [role='combobox'], label";

// The selection of an element inside the block that owns it.
export function useSelectionOf(selectionKey: string, kind: SelectableProps["kind"], label: string) {
  const editor = useEditor();
  const owner = useEditorOwner();
  const instance = useId();
  const name = elementName(kind, label);
  const selection: Selection = { key: selectionKey, kind, label: name, crumbs: [...owner.crumbs, name], parent: owner.selection, instance };
  const current = editor?.selection;
  return { editor, selection, selected: current?.key === selectionKey && (!current.instance || current.instance === instance) };
}

export function Selectable({ selectionKey, kind, label, as = "span", className, style, press = "pass", chrome, data, children }: SelectableProps) {
  const { editor, selection, selected } = useSelectionOf(selectionKey, kind, label);
  const Element = as;
  if (!editor) return <Element className={className} style={style} {...data}>{children}</Element>;
  const mine = (target: EventTarget) => (target as HTMLElement).closest?.("[data-selectable]");
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    // The innermost element takes the press; the mini toolbar stops its own.
    if (mine(event.target) !== event.currentTarget) return;
    if (press === "background" && (event.target as HTMLElement).closest(CONTROLS)) return;
    if (!selected) editor.select(selection);
  };
  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (press !== "select-first" || selected || mine(event.target) !== event.currentTarget) return;
    // The words open the wording editor as before; the rest only selects.
    if ((event.target as HTMLElement).closest("[data-copy-id]")) return;
    if (!(event.target as HTMLElement).closest(CONTROLS)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    editor.select(selection);
  };
  return (
    <Element
      className={className}
      style={style}
      {...data}
      data-selectable={selectionKey}
      data-selectable-kind={kind}
      data-selected={selected ? "true" : undefined}
      tabIndex={0}
      role="group"
      aria-label={label}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onKeyDown={onKeyDown}
    >
      {children}
      {selected && chrome && <Suspense fallback={null}>{chrome}</Suspense>}
    </Element>
  );
}

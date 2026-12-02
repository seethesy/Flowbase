import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { ConfirmationDialog } from "../../components/shared";
import { usePermissions } from "../permissions";
import { usePageLayoutContext, usePageLayout } from "./layout-state";
import { layoutItemGone, type BlockStyle } from "../../../shared/layout";
import type { PageLayout } from "./layout-context";
import { styleClass, styleVars } from "./layout-style-view";

export const LayoutBlockContext = createContext<string | null>(null);
export function useDeletion() {
  const { actor } = usePermissions();
  return (name: string) => ({ at: new Date().toISOString(), by: actor?.userId ?? "Admin", name: name.slice(0, 200) || "Item" });
}
export function DeleteLayoutButton({ name, onDelete, permanent = false }: { name: string; onDelete: () => void; permanent?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={permanent ? "layout-delete layout-delete--permanent" : "layout-delete"} aria-label={`${permanent ? "Delete permanently" : "Delete"} ${name}`} onClick={() => setOpen(true)}>
      {permanent ? "Delete permanently" : <Trash2 size={14} />}
    </button>
    <ConfirmationDialog confirmLabel="Confirm" cancelLabel="Cancel" description="Changes apply when you save the layout." open={open} onClose={() => setOpen(false)} title={`${permanent ? "Delete permanently" : "Delete"} ${name}?`}
      onConfirm={() => { onDelete(); setOpen(false); }}>
      {permanent ? "This can't be undone. Built-in items return only through Reset page layout." : `Delete ${name} from this layout? You can restore it from Deleted items.`}
    </ConfirmationDialog>
  </>;
}
const HeaderStyleButton = lazy(() => import("./layout-header-style"));
// A card heading or the page heading (FLOW-282, FLOW-432): deleted to Deleted
// items, or restyled. `layout` is the page's when the heading sits outside its
// PageGrid (a PageHeader); else the surrounding grid's.
export function LayoutHeader({ headerKey, name, children, layout: given }: { headerKey: string; name: string; children: ReactNode; layout?: PageLayout | null }) {
  const context = usePageLayoutContext();
  const layout = given === undefined ? context : given;
  const deletion = useDeletion();
  const state = layout?.doc?.headers?.[headerKey];
  if (state && layoutItemGone(state)) return null;
  const look = state?.style;
  const styled = look ? { className: styleClass(look), style: styleVars(look) } : null;
  if (!layout?.editing) return styled ? <div {...styled} className={`layout-header-styled ${styled.className}`}>{children}</div> : <>{children}</>;
  const change = (values: { style?: BlockStyle; deleted?: ReturnType<typeof deletion> }) => layout.update((doc) => ({
    ...doc, headers: { ...doc.headers, [headerKey]: { ...doc.headers?.[headerKey], ...values } },
  }));
  // FLOW-389 AC4: the delete button sits on the heading's own line, never on a
  // line of its own above the card's content.
  return <div className={`layout-header ${styled?.className ?? ""}`} style={styled?.style}>{children}
    <Suspense fallback={null}><HeaderStyleButton name={name} style={look} onChange={(style) => change({ style })} /></Suspense>
    <DeleteLayoutButton name={name} onDelete={() => change({ deleted: deletion(name) })} />
  </div>;
}
export function PageSubtitle({ pageKey, children }: { pageKey: string; children: ReactNode }) {
  const layout = usePageLayout(pageKey, [], null);
  const deletion = useDeletion();
  if (layout.doc?.headers?.["page-subtitle"] && layoutItemGone(layout.doc.headers["page-subtitle"])) return null;
  return <p>{children}{layout.editing && <DeleteLayoutButton name="Page subtitle" onDelete={() => layout.update((doc) => ({
    ...doc, headers: { ...doc.headers, "page-subtitle": { deleted: deletion("Page subtitle") } },
  }))} />}</p>;
}
export const useLayoutBlockId = () => useContext(LayoutBlockContext);

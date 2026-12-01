import { lazy, Suspense } from "react";

// A page's Note in normal mode (FLOW-355), loaded on demand so pages without a
// Note don't load the rich-text editor.
const PageNoteView = lazy(() => import("./note-doc").then((module) => ({ default: module.PageNote })));

export function LazyPageNote(props: { pageKey: string; itemId: string; fallback: string; className: string }) {
  return (
    <Suspense fallback={<p className={props.className}>{props.fallback}</p>}>
      <PageNoteView {...props} />
    </Suspense>
  );
}

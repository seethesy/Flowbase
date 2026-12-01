import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { T } from "../copy";
import { usePageLayoutContext } from "./layout-context";

// FLOW-363: every card on a page grid has a heading line. A built-in block whose
// own content already has a heading keeps it; one without gets an editable
// heading that reads "Heading" until the Admin changes its wording (one key per
// page and block). The card's "Hide title bar" style hides it like any other
// card title (.layout-title-hidden).

const OWN_HEADING = "h1, h2, h3, h4, [role='heading']:not(.block-heading)";

export const blockHeadingKey = (pageKey: string, blockId: string) =>
  `layout.block-heading.${pageKey.replace(/[^a-z0-9-]+/gi, "-")}.${blockId}`;

export function BlockHeading({ blockId, children }: { blockId: string; children: ReactNode }) {
  const pageKey = usePageLayoutContext()?.pageKey ?? null;
  const ref = useRef<HTMLDivElement>(null);
  // Unknown until the content has rendered once, so a card that has its own
  // heading never flashes a second one.
  const [needed, setNeeded] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const check = () => {
      const own = [...element.querySelectorAll(OWN_HEADING)].some((node) => !node.classList.contains("block-heading"));
      setNeeded(!own);
    };
    check();
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(check);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  if (!pageKey) return <>{children}</>;
  return (
    <div ref={ref} className="block-heading-wrap">
      {needed && (
        <h2 className="block-heading">
          <T id={blockHeadingKey(pageKey, blockId)}>Heading</T>
        </h2>
      )}
      {children}
    </div>
  );
}

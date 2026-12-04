import { useLayoutEffect, useRef, useState } from "react";

// FLOW-534: in edit mode, a card stretched to its row's tallest card (FLOW-461)
// labels the extra space under its content "Stretched to match row", so the
// cause of empty space is visible on every page. "Fill the whole space" off
// (the Layout tab) makes it only as tall as its content. Edit chrome: its
// wording isn't wrapped in <T>.

// Extra space under the content at least this tall gets the label.
export const STRETCH_MIN = 32;

// How much of `frame` is empty space below its content, in CSS px.
export function stretchedSpace(frame: HTMLElement): number {
  const surface = frame.querySelector<HTMLElement>(".layout-block-body :is(.panel, .dashboard-card, section)") ?? frame.querySelector<HTMLElement>(".layout-block-body");
  if (!surface) return 0;
  const bottom = surface.getBoundingClientRect().bottom;
  const children = [...surface.children].filter((child) => !(child as HTMLElement).hidden);
  if (!children.length) return 0;
  const content = Math.max(...children.map((child) => child.getBoundingClientRect().bottom));
  const scale = frame.offsetHeight ? frame.getBoundingClientRect().height / frame.offsetHeight : 1;
  return Math.max(0, (bottom - content) / scale - Number.parseFloat(getComputedStyle(surface).paddingBottom || "0"));
}

export function StretchNote({ filling }: { filling: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [space, setSpace] = useState(0);
  useLayoutEffect(() => {
    const frame = ref.current?.parentElement;
    if (!frame || !filling) {
      setSpace(0);
      return;
    }
    const check = () => setSpace(stretchedSpace(frame));
    check();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(check);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [filling]);
  return (
    <span ref={ref} className="layout-stretch-note" hidden={space < STRETCH_MIN} style={{ height: space }}>
      Stretched to match row
    </span>
  );
}

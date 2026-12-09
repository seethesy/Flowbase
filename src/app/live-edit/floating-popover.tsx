import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

// A live-edit popover drawn above the page (FLOW-423), so no card, table or
// grid block clips it and opening it never changes a card's height. It renders
// a zero-size marker where it is used and positions itself against the
// marker's parent: under it ("below", e.g. the Columns button) or inside its
// top-right corner ("top-right", e.g. a block's Style). It flips above, or
// shrinks to the viewport, when there isn't room, and scrolls inside itself
// when it is longer than the screen. Escape or a click outside closes it.

const GAP = 4;
const MARGIN = 8;

type Place = "below" | "top-right";
type Position = { left: number; top?: number; bottom?: number; maxHeight: number };

// Where the popover goes for an anchor box, its own size and the viewport.
// Exported for tests.
export function placePopover(
  anchor: { top: number; bottom: number; left: number; right: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  place: Place,
): Position {
  const left = Math.max(
    MARGIN,
    Math.min(place === "below" ? anchor.left : anchor.right - MARGIN - size.width, viewport.width - MARGIN - size.width),
  );
  const start = place === "below" ? anchor.bottom + GAP : anchor.top + 32;
  const below = viewport.height - MARGIN - start;
  const above = (place === "below" ? anchor.top - GAP : anchor.top) - MARGIN;
  // Below when it fits there, or when there's at least as much room below.
  if (size.height <= below || below >= above) return { left, top: Math.max(MARGIN, start), maxHeight: Math.max(120, below) };
  return { left, bottom: viewport.height - (place === "below" ? anchor.top - GAP : anchor.top), maxHeight: above };
}

export function FloatingPopover({
  className,
  label,
  place = "below",
  onClose,
  onClick,
  children,
}: {
  className: string;
  label: string;
  place?: Place;
  onClose: () => void;
  onClick?: (event: MouseEvent) => void;
  children: ReactNode;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<Position | null>(null);
  // Where focus was when it opened, read before anything inside it (an
  // autoFocus box, FLOW-774) takes focus.
  const [previous] = useState(() => (typeof document === "undefined" ? null : document.activeElement as HTMLElement | null));
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const update = () => {
      const anchor = marker.current?.parentElement;
      const element = popover.current;
      if (!anchor || !element) return;
      // Measure at its natural height: the max-height last applied would cap it.
      const height = element.scrollHeight;
      setPosition(
        placePopover(
          anchor.getBoundingClientRect(),
          { width: element.offsetWidth, height },
          { width: window.innerWidth, height: window.innerHeight },
          place,
        ),
      );
    };
    update();
    // Scrolling inside the popover moves nothing; the page scrolling does.
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node && popover.current?.contains(event.target))) update();
    };
    window.addEventListener("resize", update);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [place]);

  useEffect(() => {
    // Focus moves into the popover (it sits at the end of the page), unless a
    // box inside it already has it, and back to where it was when it closes.
    const element = popover.current;
    if (!element?.contains(document.activeElement)) element?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popover.current?.contains(target) || marker.current?.parentElement?.contains(target)) return;
      // A dropdown list opened from inside the popover is drawn in its own portal.
      if (target instanceof Element && target.closest(".fb-select-list")) return;
      close.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) close.current();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      const focused = document.activeElement;
      if (previous?.isConnected && (!focused || focused === document.body || element?.contains(focused))) previous.focus({ preventScroll: true });
    };
  }, [previous]);

  const style: CSSProperties = position
    ? { position: "fixed", left: position.left, right: "auto", top: position.top ?? "auto", bottom: position.bottom ?? "auto", maxHeight: position.maxHeight }
    : { position: "fixed", left: 0, top: 0, right: "auto", visibility: "hidden" };
  return (
    <>
      <span ref={marker} hidden />
      {createPortal(
        <div ref={popover} className={`${className} layout-floating-popover`} role="dialog" aria-label={label} tabIndex={-1} style={style} onClick={onClick}>
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}

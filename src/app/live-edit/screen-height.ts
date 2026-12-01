import { useEffect, useState } from "react";

// The screen height grid rows are a percentage of (FLOW-357): the window's
// height less the app header, the same on every page of the device. Page grids
// and card grids (FLOW-390) both size their rows from it.
export function screenHeight() {
  if (typeof window === "undefined") return 0;
  const header = document.querySelector<HTMLElement>(".top-header");
  return Math.max(0, window.innerHeight - (header?.offsetHeight ?? 0));
}

// The screen height, kept current on resize.
export function useScreenHeight() {
  const [screen, setScreen] = useState(screenHeight);
  useEffect(() => {
    const measure = () => setScreen(screenHeight());
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return screen;
}

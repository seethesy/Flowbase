import { useState } from "react";
import { useAuth } from "../../app/auth";

export const clampColumnWidth = (width: number) => Math.max(40, Math.min(1200, Math.round(width)));

// A viewer's widths belong to this browser. The Admin's layout remains the
// default until the viewer drags a column here.
export function useTableWidths(tableKey: string) {
  const userId = useAuth()?.user.id ?? "anonymous";
  const storageKey = `flowbase.table-widths.${userId}.${tableKey}`;
  const [stored, setStored] = useState<{ key: string; widths: Record<string, number> }>(() => ({ key: storageKey, widths: readWidths(storageKey) }));
  const widths = stored.key === storageKey ? stored.widths : readWidths(storageKey);
  const resize = (key: string, width: number) => {
    const next = { ...widths, [key]: clampColumnWidth(width) };
    localStorage.setItem(storageKey, JSON.stringify(next));
    setStored({ key: storageKey, widths: next });
  };
  return { widths, resize };
}

function readWidths(key: string): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter((entry) =>
      Number.isFinite(entry[1]) && typeof entry[1] === "number" && entry[1] >= 40 && entry[1] <= 1200));
  } catch { return {}; }
}

import { useEffect, useState } from "react";
import { useAuth } from "../../app/auth";

// Rows per page (FLOW-424): every list table offers 10, 25, 50 or 100 rows,
// 25 by default, remembered per person and per table on this device, as the
// lead tables do (`flowbase.leads.page-size.<user>`).
export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

export const pageSizeKey = (userId: string, tableKey: string) => `flowbase.page-size.${userId}.${tableKey}`;

// The stored choice, or the default when there is none (or it isn't one of the sizes).
export function readPageSize(userId: string, tableKey: string): number {
  try {
    const stored = Number(localStorage.getItem(pageSizeKey(userId, tableKey)));
    return (PAGE_SIZES as readonly number[]).includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

export function writePageSize(userId: string, tableKey: string, size: number) {
  try {
    localStorage.setItem(pageSizeKey(userId, tableKey), String(size));
  } catch {
    // Storage full or blocked: the choice lasts until the page reloads.
  }
}

// The viewer's page size for one table, and a setter that remembers it.
export function usePageSize(tableKey: string): [number, (size: number) => void] {
  const userId = useAuth()?.user.id ?? "anonymous";
  const [size, setSize] = useState(() => readPageSize(userId, tableKey));
  useEffect(() => setSize(readPageSize(userId, tableKey)), [userId, tableKey]);
  return [
    size,
    (next: number) => {
      setSize(next);
      writePageSize(userId, tableKey, next);
    },
  ];
}

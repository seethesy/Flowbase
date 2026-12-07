import type { ReactNode } from "react";
import { usePageLayout } from "./layout-state";
import "./record-page.css";
import "./glance.css";

// The Option A record page (FLOW-601, FLOW-607): with no saved arrangement the
// page's code columns draw as a wide column and a 320px rail; a saved one
// keeps its own grid.
export function RecordPageLayout({ pageKey, children }: { pageKey: string; children: ReactNode }) {
  const layout = usePageLayout(pageKey, [], null);
  return <div className={layout.doc ? "record-page-layout" : "record-page-layout record-default-layout"}>{children}</div>;
}

// At a glance tiles for a record with no field registry source (an invoice,
// an order list, FLOW-607/610): the same tiles as the At a glance organizer
// (FLOW-600), in a fixed order. A record with fewer facts shows fewer tiles,
// which share the row; no filler tiles.
export type GlanceTile = { key: string; label: ReactNode; value: ReactNode; sub?: ReactNode };
export function GlanceTiles({ tiles }: { tiles: GlanceTile[] }) {
  return <section className="at-a-glance" aria-label="At a glance">
    <div className="glance-tiles">
      {tiles.map((tile) => <div className="glance-tile" key={tile.key} data-glance={tile.key}>
        <small className="field-label">{tile.label}</small>
        <strong className="field-value">{tile.value}</strong>
        {tile.sub && <span>{tile.sub}</span>}
      </div>)}
    </div>
  </section>;
}

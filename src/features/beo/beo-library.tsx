import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileText, LayoutGrid, List } from "lucide-react";
import { beoListStatusLabels, beoListWhens, beoListWhenLabels, type BeoListRow, type BeoListWhen } from "../../../shared/beo-list";
import { formatBusinessDate, utcToBusinessTime } from "../../../shared/time";
import { LabelT, T, useCopy } from "../../app/copy";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { useFilterSet } from "../../components/filter-row";
import { LayoutItem } from "../../app/live-edit/layout-row";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { Button, EmptyState, ErrorText, FilterBar, LoadingSkeleton, PageHeader, SearchInput, rowOpenProps } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { beoApi } from "../../services/beo";
import "../sales/proposal-library.css";

// FLOW-521 A1: the BEOs tab on the Events page and on the Documents page, built
// like Leads › Proposals: every BEO the viewer may open, with its saved PDF in
// Documents, as a list or a grid. Clicking a row or card opens the BEO (the
// structured BEO editor for one built from a structured proposal, today's BEO
// page otherwise). Leads › BEO keeps its status table.

type View = "list" | "grid";
const viewKey = (userId: string | undefined) => `flowbase.beos.view.${userId ?? "anonymous"}`;
const readView = (userId: string | undefined): View => {
  try { return localStorage.getItem(viewKey(userId)) === "grid" ? "grid" : "list"; }
  catch { return "list"; }
};
const writeView = (userId: string | undefined, view: View) => {
  try { localStorage.setItem(viewKey(userId), view); } catch { /* not remembered */ }
};
const eventDate = (row: BeoListRow) => formatBusinessDate(utcToBusinessTime(new Date(row.eventStartsAt)).date);
const updatedOn = (row: BeoListRow) => formatBusinessDate(utcToBusinessTime(new Date(row.updatedAt)).date);

function Labels({ row }: { row: BeoListRow }) {
  return (
    <span className="proposal-file-labels">
      <span className={`badge ${row.status === "approved" || row.status === "final" ? "success" : row.status === "awaiting_approval" ? "warning" : "neutral"}`}>
        <LabelT id="labels.beo-list-status" value={row.status}>{beoListStatusLabels[row.status]}</LabelT>
      </span>
      {row.structured && <span className="badge info"><T id="beo-library.labels.structured">Built from proposal</T></span>}
    </span>
  );
}
const SavedFile = ({ row }: { row: BeoListRow }) =>
  row.pdf ? <span className="proposal-file-type"><T id="beo-library.file.pdf">PDF</T></span> : <span className="muted"><T id="beo-library.no-file">No file yet</T></span>;

export function BeoLibrary() {
  const navigate = useNavigate();
  const { actor } = usePermissions();
  const searchPlaceholder = useCopy("beo-library.search.placeholder", "Search BEOs…");
  const [when, setWhen] = useState<BeoListWhen>("upcoming");
  const [search, setSearch] = useState("");
  const filters = useFilterSet({ search: [search, setSearch, ""], when: [when, setWhen, "upcoming"] });
  const [view, setView] = useState<View>(() => readView(actor?.userId));
  const beos = useResource(["beos", when, "library"], () => beoApi.list({ when }));
  const choose = (next: View) => { setView(next); writeView(actor?.userId, next); };
  const open = (row: BeoListRow) => rowOpenProps(() => navigate(`/events/${row.eventId}/beo/${row.id}`));
  if (beos.error) return <ErrorText message={beos.error} />;
  const term = search.trim().toLowerCase();
  const rows = (beos.data ?? []).filter((row) => !term || `${row.eventTitle} ${row.pdf?.name ?? ""}`.toLowerCase().includes(term));
  return (
    <>
      <PageHeader pageKey="beos.library" title={<T id="beo-library.title">BEOs</T>}
        subtitle={<T id="beo-library.subtitle">Every BEO, with its saved PDF.</T>}>
        <div className="proposal-view-toggle" role="group" aria-label="View">
          <Button variant={view === "list" ? "default" : "outline"} aria-pressed={view === "list"} onClick={() => choose("list")}>
            <List size={16} /><T id="beo-library.list-view">List</T>
          </Button>
          <Button variant={view === "grid" ? "default" : "outline"} aria-pressed={view === "grid"} onClick={() => choose("grid")}>
            <LayoutGrid size={16} /><T id="beo-library.grid-view">Grid</T>
          </Button>
        </div>
      </PageHeader>
      {/* One layout for both tabs (Events and Documents). */}
      <PageGrid pageKey="beos.library">
        <Block id="files" name="BEO files" h={20}>
          <FilterBar state={filters} actionsOf="beo-library.files">
            <SearchInput value={search} onChange={setSearch} placeholder={searchPlaceholder} copyId="beo-library.search.placeholder" />
            <LayoutItem id="beo-library.when" name="When">
              <Dropdown variant="filter" aria-label="When" value={when}
                options={beoListWhens.map((value) => ({ value, label: <LabelT id="labels.beo-list-when" value={value}>{beoListWhenLabels[value]}</LabelT>, text: beoListWhenLabels[value] }))}
                onValueChange={(next) => setWhen(next as BeoListWhen)} />
            </LayoutItem>
          </FilterBar>
          {beos.loading && !beos.data ? <LoadingSkeleton />
            : !rows.length ? <EmptyState title={<T id="beo-library.none">No BEOs</T>}
              description={<T id="beo-library.none-description">BEOs appear here once they are generated for an event.</T>} />
              : view === "list"
                ? <div className="table-scroll"><table className="proposal-file-table" aria-label="BEO files">
                  <thead><tr>
                    <th><T id="beo-library.name">Name</T></th>
                    <th><T id="beo-library.file">File</T></th>
                    <th><T id="beo-library.event-date">Event date</T></th>
                    <th><T id="beo-library.updated">Updated</T></th>
                  </tr></thead>
                  <tbody>{rows.map((row) => <tr key={row.id} className="table-row-openable" tabIndex={0} aria-label={`Open ${row.eventTitle} BEO`} {...open(row)}>
                    <td>{row.eventTitle} <Labels row={row} /></td>
                    <td><SavedFile row={row} /></td>
                    <td>{eventDate(row)}</td>
                    <td>{updatedOn(row)}</td>
                  </tr>)}</tbody>
                </table></div>
                : <ul className="proposal-file-grid" aria-label="BEO files">{rows.map((row) => <li key={row.id}
                  className="proposal-file-card proposal-file-card--openable" tabIndex={0} aria-label={`Open ${row.eventTitle} BEO`} {...open(row)}>
                  <FileText size={28} aria-hidden />
                  <strong>{row.eventTitle}</strong>
                  <Labels row={row} />
                  <SavedFile row={row} />
                  <span className="proposal-file-date">{eventDate(row)}</span>
                </li>)}</ul>}
        </Block>
      </PageGrid>
    </>
  );
}

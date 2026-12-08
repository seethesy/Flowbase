import { Dropdown } from "../../components/ui/Dropdown";
import { proposalPath } from "../../../shared/proposals";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { useState } from "react";
import { Link } from "react-router-dom";
import { StatusPill } from "../../components/ui/status-pill";
import { pipelineLabels, pipelineStatusSchema } from "../../../shared/pipeline";
import { clientRecord, filterSalesRows, salesCsv, salesFilterSchema, type SalesFilter, type SalesRow } from "../../../shared/sales";
import { TableActions } from "../../components/filter-row";
import { Download } from "lucide-react";
import { useResource } from "../../app/useResource";
import { Button, DataTable, EditableCell, LoadingSkeleton, PageHeader, Section, ErrorText } from "../../components/shared";
import type { ColumnDef } from "@tanstack/react-table";
import { salesApi } from "../../services/sales";
import { proposalsApi } from "../../services/proposals";
import { staffApi } from "../../services/staff";
import { usePermissions } from "../../app/permissions";
import { eventScope } from "../../../shared/policy";
import "./sales.css";
import { RoundCheck } from "../../components/ui/round-check";
import { T, useCopy } from "../../app/copy";

const dollars = (cents: number | null) => cents === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const day = (value: string | null) => value ? value.slice(0, 10) : "—";
const download = (name: string, content: string) => {
  const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
};
const path = (row: SalesRow) => row.kind === "lead" ? `/events/${row.id}` : row.kind === "client" ? `/clients/${row.id}` : row.kind === "proposal" ? proposalPath(row.id) : `/events/${row.eventId}`;
// FLOW-709: the Type values in sentence case.
const salesKinds = ["all", "lead", "client", "event", "proposal"] as const;
const salesKindLabels: Record<(typeof salesKinds)[number], string> = { all: "All", lead: "Lead", client: "Client", event: "Event", proposal: "Proposal" };
const stageLabel = (stage: string) => {
  const parsed = pipelineStatusSchema.safeParse(stage);
  return parsed.success ? pipelineLabels[parsed.data] : stage;
};

// A proposal row's title and salesperson are edited in place (FLOW-261/275) and
// saved to the proposal itself, keeping its notes. Only managers whose scope is
// every event pick another salesperson; the API enforces both rules.
function useProposalEdits(reload: () => unknown) {
  const { actor, can } = usePermissions();
  const staff = useResource(["staff"], () => staffApi.list(), { reference: true });
  const canEdit = can("proposals.write");
  const canAssign = canEdit && actor !== null && eventScope(actor) === "all";
  const save = async (id: string, change: { title?: string; assignedSalespersonId?: string | null }) => {
    const current = await proposalsApi.get(id);
    await proposalsApi.update(id, {
      title: change.title ?? current.title,
      notes: current.notes,
      assignedSalespersonId: change.assignedSalespersonId !== undefined
        ? change.assignedSalespersonId : current.assignedSalesperson?.id ?? null,
    });
    reload();
  };
  const people = (staff.data ?? []).filter((member) => member.active)
    .map((member) => ({ value: member.id, label: member.name }));
  return { canEdit, canAssign, save, people };
}

export function SalesTracker() {
  const viewNamePlaceholder = useCopy("sales.sales-tracker.view-name.placeholder", "View name");
  const data = useResource(["sales", "rows"], salesApi.list);
  const edits = useProposalEdits(() => data.reload());
  const views = useResource(["sales", "views"], salesApi.views);
  const [filter, setFilter] = useState<SalesFilter>(salesFilterSchema.parse({}));
  const [viewName, setViewName] = useState("");
  const [error, setError] = useState("");
  if (data.error) return <ErrorText message={data.error} />;
  if (!data.data) return <LoadingSkeleton />;
  const rows = filterSalesRows(data.data.rows, filter);
  const owners = [...new Map(data.data.rows.filter((row) => row.ownerId).map((row) => [row.ownerId!, row.owner ?? "Unassigned"] as const)).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const patch = (value: Partial<SalesFilter>) => setFilter({ ...filter, ...value });
  return <>
    <PageHeader pageKey="sales.tracker" title={<T id="sales.sales-tracker.sales-tracker">Sales tracker</T>} subtitle={<T id="sales.sales-tracker.open-leads-clients-events-and">Open leads, clients, events and proposals</T>} />
    {error && <p role="alert">{error}</p>}
    <PageGrid pageKey="sales.tracker">
    <Block id="filters" name="Filters" h={5}>
    <div className="sales-filters" aria-label="Sales tracker filters">
      <label><T id="sales.sales-tracker.search">{"Search "}</T><input value={filter.search} onChange={(event) => patch({ search: event.target.value })} /></label>
      <label><T id="sales.sales-tracker.type">{"Type "}</T><Dropdown value={filter.kind} onChange={(event) => patch({ kind: event.target.value as SalesFilter["kind"] })}>
        {salesKinds.map((kind) => <option key={kind} value={kind}>{salesKindLabels[kind]}</option>)}
      </Dropdown></label>
      <label><T id="sales.sales-tracker.stage">{"Stage "}</T><Dropdown value={filter.stage} onChange={(event) => patch({ stage: event.target.value })}>
        <option value="">All stages</option>{[...new Set(data.data.rows.map((row) => row.stage))].sort().map((stage) => <option key={stage} value={stage}>{stageLabel(stage)}</option>)}
      </Dropdown></label>
      <label><T id="sales.sales-tracker.salesperson">{"Salesperson "}</T><Dropdown value={filter.owner ?? ""} onChange={(event) => patch({ owner: event.target.value || undefined })}>
        <option value="">All salespeople</option>{owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </Dropdown></label>
      <label><T id="sales.sales-tracker.sort">{"Sort "}</T><Dropdown value={filter.sort} onChange={(event) => patch({ sort: event.target.value as SalesFilter["sort"] })}>
        <option value="activity">Recent activity</option><option value="eventDate">Event date</option><option value="client">Client</option><option value="total">Total</option>
      </Dropdown></label>
      {/* FLOW-709: a checkbox with its label beside it. */}
      <label className="sales-filter-check"><RoundCheck checked={filter.history} onChange={(event) => patch({ history: event.target.checked })} /><T id="sales.sales-tracker.include-finished-and-lost-events">{" Include finished and lost events"}</T></label>
    </div>
    </Block>
    <Block id="views" name="Saved views" h={3}>
    <div className="sales-actions">
      <label><T id="sales.sales-tracker.saved-views">{"Saved views "}</T><Dropdown aria-label="Saved views" value="" onChange={(event) => { const view = views.data?.find((item) => item.id === event.target.value); if (view) setFilter(view.filter); }}>
        <option value="">Choose a view</option>{views.data?.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
      </Dropdown></label>
      <input aria-label="New view name" placeholder={viewNamePlaceholder} data-copy-id="sales.sales-tracker.view-name.placeholder" maxLength={80} value={viewName} onChange={(event) => setViewName(event.target.value)} />
      <Button disabled={!viewName.trim()} onClick={async () => { try { await salesApi.saveView(viewName.trim(), filter); setViewName(""); views.reload(); } catch (cause) { setError((cause as Error).message); } }}><T id="sales.sales-tracker.save-view">Save view</T></Button>
      {views.data?.map((view) => <Button key={view.id} variant="destructive" onClick={async () => { try { await salesApi.deleteView(view.id); views.reload(); } catch (cause) { setError((cause as Error).message); } }}><T id="sales.sales-tracker.delete" values={{ name: view.name }}>{"Delete {name}"}</T></Button>)}
    </div>
    </Block>
    <Block id="table" name="Sales table" h={24}>
    {/* FLOW-596: the Data table look, sorting and the pager. */}
    <Section title={<T id="sales.sales-tracker.rows" values={{ rowsCount: rows.length }}>{"{rowsCount} rows"}</T>}>
      {/* FLOW-709: Export CSV in the table's toolbar, not floating above the filters. */}
      <TableActions table="sales.sales-tracker.table">
        <Button variant="outline" disabled={!rows.length} onClick={() => download("sales-tracker.csv", salesCsv(rows))}><Download size={16} /><T id="sales.sales-tracker.export-csv">Export CSV</T></Button>
      </TableActions>
      <DataTable search={false} data={rows} columns={salesColumns(edits)} copyKey="sales.sales-tracker.table" label={<T id="sales.sales-tracker.rows-label">rows</T>} />
    </Section>
    </Block>
    </PageGrid>
  </>;
}

export function ClientSalesTracker({ clientId }: { clientId: string }) {
  const data = useResource(["sales", "client", clientId], () => salesApi.client(clientId));
  if (data.error) return <ErrorText message={data.error} />;
  if (!data.data) return <LoadingSkeleton />;
  return <Section title={<T id="sales.client-sales-tracker.client-proposal-tracker">Client proposal tracker</T>}>
    <p><T id="sales.client-sales-tracker.events-lifetime-booked-total" values={{ eventCount: data.data.eventCount, dollars: dollars(data.data.lifetimeBookedCents) }}>{"{eventCount} events · Lifetime booked total: {dollars}"}</T></p>
    {data.data.events.map((event) => <article className="sales-client-event" key={event.eventId}>
      <h3><Link to={`/events/${event.eventId}`}>{event.title}</Link></h3>
      <p>{day(event.eventDate)} · <StatusPill status={event.status} /> · <T id="sales.client-sales-tracker.booked" values={{ day: day(event.bookedAt) }}>{"Booked {day}"}</T></p>
      <p><T id="sales.client-sales-tracker.total-received-balance-due" values={{ dollars: dollars(event.totalCents), dollars2: dollars(event.receivedCents), dollars3: dollars(event.balanceCents) }}>{"Total {dollars} · Received {dollars2} · Balance due {dollars3}"}</T></p>
      {event.proposals.map((proposal) => <div key={proposal.id}>
        <Link to={proposalPath(proposal.id)}>{proposal.title}</Link> · <StatusPill status={proposal.stage} />
        <span><T id="sales.client-sales-tracker.versions">{" · Versions: "}</T>{proposal.versions.map((version) => `v${version.number} ${dollars(version.totalCents)}`).join(", ") || <T id="sales.client-sales-tracker.none">None</T>}</span>
      </div>)}
    </article>)}
  </Section>;
}

export function SalesReports() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const data = useResource(["sales", "reports", from, to], () => salesApi.report({ from, to }));
  if (data.error) return <ErrorText message={data.error} />;
  if (!data.data) return <LoadingSkeleton />;
  const report = data.data;
  const reportRows: (string | number | null)[][] = [["Section", "Name", "Count", "Total", "Rate"],
    ...report.pipeline.map((row) => ["Pipeline", row.stage, row.count, row.totalCents / 100, null]),
    ...report.bookedByMonth.map((row) => ["Booked", row.month, row.count, row.totalCents / 100, null]),
    ...report.winBySalesperson.map((row) => ["Salesperson", row.owner, row.decided, null, row.rate]),
    ...report.winBySource.map((row) => ["Source", row.source, row.decided, null, row.rate])];
  const csv = reportRows.map((row) => row.map((value) => {
    const content = String(value ?? "");
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(content) ? `'${content}` : content;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  return <><PageHeader pageKey="sales.reports" title={<T id="sales.sales-reports.sales-reports">Sales reports</T>} subtitle={<T id="sales.sales-reports.pipeline-booked-events-and-win">Pipeline, booked events and win rates</T>} />
    <PageGrid pageKey="sales.reports">
    <Block id="actions" name="Dates and export" h={4}>
    <p><Link to="/sales/analytics"><T id="sales.sales-reports.sales-tracker">← Sales tracker</T></Link></p>
    <div className="sales-actions"><label><T id="sales.sales-reports.from">{"From "}</T><input aria-label="Report from" type="date" value={from} onChange={(event) => { setFrom(event.target.value); if (to && event.target.value > to) setTo(""); }} /></label><label><T id="sales.sales-reports.to">{"To "}</T><input aria-label="Report to" type="date" value={to} onChange={(event) => { setTo(event.target.value); if (from && event.target.value < from) setFrom(""); }} /></label><Button onClick={() => download("sales-reports.csv", csv)}><T id="sales.sales-reports.export-csv">Export CSV</T></Button></div>
    </Block>
    <Block id="pipeline" name="Pipeline by proposal stage" h={10} w={6}>
    <Section title={<T id="sales.sales-reports.pipeline-by-proposal-stage">Pipeline by proposal stage</T>}><table className="sales-table"><thead><tr><th><T id="sales.sales-reports.stage">Stage</T></th><th><T id="sales.sales-reports.count">Count</T></th><th><T id="sales.sales-reports.total">Total</T></th></tr></thead><tbody>{report.pipeline.map((row) => <tr key={row.stage}><td><StatusPill status={row.stage} /></td><td>{row.count}</td><td>{dollars(row.totalCents)}</td></tr>)}</tbody></table></Section>
    </Block>
    <Block id="booked-by-month" name="Booked total by event month" h={10} w={6}>
    <Section title={<T id="sales.sales-reports.booked-total-by-event-month">Booked total by event month</T>}><table className="sales-table"><thead><tr><th><T id="sales.sales-reports.month">Month</T></th><th><T id="sales.sales-reports.events">Events</T></th><th><T id="sales.sales-reports.total">Total</T></th></tr></thead><tbody>{report.bookedByMonth.map((row) => <tr key={row.month}><td>{row.month}</td><td>{row.count}</td><td>{dollars(row.totalCents)}</td></tr>)}</tbody></table></Section>
    </Block>
    <Block id="win-rates" name="Win rates" h={14}>
    {(["winBySalesperson", "winBySource"] as const).map((key) => <Section key={key} title={key === "winBySource" ? <T id="sales.sales-reports.win-rate-by-lead-source">Win rate by lead source</T> : <T id="sales.sales-reports.win-rate-by-salesperson">Win rate by salesperson</T>}><table className="sales-table"><thead><tr><th>{key === "winBySource" ? <T id="sales.sales-reports.source">Source</T> : <T id="sales.sales-reports.salesperson">Salesperson</T>}</th><th><T id="sales.sales-reports.wins">Wins</T></th><th><T id="sales.sales-reports.decided">Decided</T></th><th><T id="sales.sales-reports.win-rate">Win rate</T></th></tr></thead><tbody>{report[key].map((row) => <tr key={"source" in row ? row.source : row.owner}><td>{"source" in row ? row.source : row.owner}</td><td>{row.wins}</td><td>{row.decided}</td><td>{row.rate === null ? "—" : `${Math.round(row.rate * 100)}%`}</td></tr>)}</tbody></table></Section>)}
    </Block>
    </PageGrid>
  </>;
}

// FLOW-596: the Sales tracker's columns for DataTable. Each sorts on its value;
// the client cell links to the record and, for a proposal the viewer may edit,
// edits its title in place; Salesperson assigns a proposal in place.
function salesColumns(edits: ReturnType<typeof useProposalEdits>): ColumnDef<SalesRow, unknown>[] {
  return [
    // FLOW-709: sentence-case types; the client once, and no leading "· ".
    { id: "kind", header: "Type", accessorFn: (row) => salesKindLabels[row.kind], cell: ({ row }) => <T id={`sales.sales-tracker.kind.${row.original.kind}`}>{salesKindLabels[row.original.kind]}</T> },
    {
      id: "client", header: "Client / record", accessorFn: (row) => clientRecord(row),
      cell: ({ row: { original: row } }) => row.kind === "proposal" && edits.canEdit
        ? <>{row.client.trim() && <><Link to={path(row)}>{row.client}</Link>{" · "}</>}<EditableCell label="Proposal title" row={row} edit="text" value={row.title}
          save={(_row, value) => edits.save(row.id, { title: value })} /></>
        : <Link to={path(row)}>{clientRecord(row)}</Link>,
    },
    { id: "eventDate", header: "Event date", accessorFn: (row) => row.eventDate ?? "", cell: ({ row }) => day(row.original.eventDate) },
    { id: "eventType", header: "Event type", accessorFn: (row) => row.eventType || "—" },
    {
      id: "stage", header: "Stage", accessorFn: (row) => row.stage,
      cell: ({ row: { original: row } }) => <>{row.proposalStage ? <StatusPill status={row.proposalStage} /> : row.eventStatus ? <StatusPill status={row.eventStatus} /> : row.leadStatus ? <StatusPill status={row.leadStatus} /> : row.stage}
        {row.approvalStatus && <span className={`badge ${row.approvalStatus === "approved" ? "success" : "neutral"}`}>{row.approvalStatus}</span>}</>,
    },
    {
      id: "owner", header: "Salesperson", accessorFn: (row) => row.owner ?? "",
      cell: ({ row: { original: row } }) => row.kind === "proposal" && edits.canAssign
        ? <EditableCell label="Salesperson" row={row} edit="select" value={row.ownerId ?? ""}
          options={[{ value: "", label: "Unassigned" }, ...edits.people,
            ...(row.ownerId && !edits.people.some((person) => person.value === row.ownerId) ? [{ value: row.ownerId, label: row.owner ?? "" }] : [])]}
          save={(_row, value) => edits.save(row.id, { assignedSalespersonId: value || null })} />
        : row.owner ?? "—",
    },
    { id: "source", header: "Source", accessorFn: (row) => row.source ?? "—" },
    { id: "total", header: "Total", accessorFn: (row) => row.totalCents, cell: ({ row }) => dollars(row.original.totalCents), meta: { numeric: true } },
    { id: "balance", header: "Balance due", accessorFn: (row) => row.balanceCents, cell: ({ row }) => dollars(row.original.balanceCents), meta: { numeric: true } },
    { id: "lastActivity", header: "Last activity", accessorFn: (row) => row.lastActivity ?? "", cell: ({ row }) => day(row.original.lastActivity) },
    { id: "nextFollowUp", header: "Next follow-up", accessorFn: (row) => row.nextFollowUp ?? "", cell: ({ row }) => day(row.original.nextFollowUp) },
  ];
}

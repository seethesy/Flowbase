import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ColumnDef } from "@tanstack/react-table";
import {
  kitchenProgressLabels,
  kitchenProgresses,
  type KitchenOverviewRow,
  type KitchenProgress,
} from "../../../shared/kitchen-overview";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { LabelT, T } from "../../app/copy";
import { useResource } from "../../app/useResource";
import { DataTable, DateTimeCell, LoadingSkeleton, ErrorText } from "../../components/shared";
import { RoundCheck } from "../../components/ui/round-check";
import { kitchenApi } from "../../services/kitchen";
import { calendarWhenParts } from "../events/calendar-entries";
import { KitchenHeading } from "./kitchen-screen";

// Kitchen › Overview (FLOW-293, FLOW-404): the kitchen's working list. One row
// per menu item of the events in the next 14 days, sorted by date then event:
// Date (with the food ready time), Event, Menu item, # Guests, Who (several
// kitchen staff), Progress (Not started / In progress / Done, pastel red, yellow
// and green) and Notes. Serving size, Special requests and Allergies are left
// out by default and can be added back in live edit's Columns. Who, Progress
// and Notes save as soon as they change, for anyone who may edit the kitchen
// menu; changing them never opens the row (FLOW-296). A row opens its event.

export function ProgressPill({ progress }: { progress: KitchenProgress }) {
  return (
    <span className={`status-pill status-pill--progress-${progress}`}>
      <LabelT id="labels.kitchen-progress" value={progress}>{kitchenProgressLabels[progress]}</LabelT>
    </span>
  );
}

export function KitchenOverviewPage() {
  const navigate = useNavigate();
  const overview = useResource(["kitchen-overview"], kitchenApi.overview);
  const [hideDone, setHideDone] = useState(false);
  const data = overview.data;
  const names = new Map((data?.staff ?? []).map((person) => [person.id, person.name]));
  const whoText = (row: KitchenOverviewRow) => row.assigneeIds.map((id) => names.get(id) ?? "").filter(Boolean).join(", ");
  const save = async (row: KitchenOverviewRow, input: Parameters<typeof kitchenApi.updateLine>[1]) => {
    await kitchenApi.updateLine(row.lineId, input);
    overview.reload();
  };
  const canEdit = () => Boolean(data?.canEdit);

  const columns: ColumnDef<KitchenOverviewRow, unknown>[] = [
    {
      id: "ready",
      header: "Date",
      accessorFn: (row) => `${row.date}T${row.foodReadyTime}`,
      cell: ({ row }) => {
        const parts = calendarWhenParts({ start: `${row.original.date}T${row.original.foodReadyTime}` });
        return <DateTimeCell date={parts.date} time={parts.time} />;
      },
    },
    { id: "event", header: "Event", accessorFn: (row) => row.eventTitle },
    {
      id: "item",
      header: "Menu item",
      accessorFn: (row) => row.menuItem,
      cell: ({ row }) => (
        <span className="kitchen-overview-item">
          {row.original.menuItem}
          {row.original.course && <small className="muted">{row.original.course}</small>}
        </span>
      ),
      meta: { csv: (row) => `${row.menuItem} (${row.course})` },
    },
    { id: "guests", header: "# Guests", accessorFn: (row) => row.guestCount ?? "—" },
    {
      id: "who",
      header: "Who",
      accessorFn: whoText,
      meta: {
        edit: "select",
        editMultiple: true,
        canEdit,
        editValue: (row) => row.assigneeIds.join(","),
        editDisplay: (row) => whoText(row) || "—",
        // Kitchen staff, and anyone already on this row so they can be taken off.
        editOptions: (row) =>
          (data?.staff ?? [])
            .filter((person) => person.kitchen !== false || row.assigneeIds.includes(person.id))
            .map((person) => ({ value: person.id, label: person.name })),
        onEdit: (row, value) => save(row, { assigneeIds: value.split(",").filter(Boolean) }),
      },
    },
    {
      id: "progress",
      header: "Progress",
      accessorFn: (row) => kitchenProgressLabels[row.progress],
      cell: ({ row }) => <ProgressPill progress={row.original.progress} />,
      meta: {
        edit: "select",
        canEdit,
        editValue: (row) => row.progress,
        editDisplay: (row) => <ProgressPill progress={row.progress} />,
        editOptions: kitchenProgresses.map((progress) => ({ value: progress, label: kitchenProgressLabels[progress] })),
        onEdit: (row, value) => save(row, { progress: value as KitchenProgress }),
      },
    },
    {
      id: "notes",
      header: "Notes",
      accessorFn: (row) => row.notes,
      meta: { edit: "text", canEdit, onEdit: (row, value) => save(row, { notes: value }) },
    },
    // Not shown by default (FLOW-404); live edit's Columns adds them back.
    { id: "serving", header: "Serving size", accessorFn: (row) => row.servingSize ?? "", meta: { defaultHidden: true } },
    { id: "requests", header: "Special requests", accessorFn: (row) => row.specialRequests, meta: { defaultHidden: true } },
    { id: "allergies", header: "Allergies", accessorFn: (row) => row.allergies.join(", "), meta: { defaultHidden: true } },
  ];
  const rows = (data?.rows ?? []).filter((row) => !hideDone || row.progress !== "done");

  return (
    <>
      <KitchenHeading tab="overview" />
      <PageGrid pageKey="kitchen.overview">
        <Block id="menu-items" name="Menu items" h={24}>
          <ErrorText message={overview.error} />
          {!data && !overview.error && <LoadingSkeleton />}
          {data && !data.rows.length && (
            <p className="muted"><T id="kitchen-overview.table.no-menu-items">No menu items for events in the next 14 days.</T></p>
          )}
          {data && data.rows.length > 0 && (
            <>
              <label className="task-check kitchen-overview-hide-done">
                <RoundCheck checked={hideDone} onChange={(event) => setHideDone(event.target.checked)} />
                <T id="kitchen-overview.table.hide-done">Hide done</T>
              </label>
              <DataTable
                copyKey="kitchen-overview.table"
                data={rows}
                columns={columns}
                onRow={(row) => navigate(`/events/${row.eventId}`)}
                label={<T id="kitchen-overview.table.menu-items">Menu items</T>}
                exportName="kitchen-overview"
              />
            </>
          )}
        </Block>
      </PageGrid>
    </>
  );
}

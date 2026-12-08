import { TrailBackLink } from "../../app/navigation-trail";
import { Dropdown } from "../../components/ui/Dropdown";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { taskDueBucketLabels, taskDueBuckets, taskFilterSchema, taskFilterValues, taskStatuses, taskStatusLabels, taskTypeLabels, taskTypes, type TaskFilter } from "../../../shared/tasks";
import { type FlowEvent } from "../../../shared/core-records";
import { taskScope } from "../../../shared/policy";
import { formatBusinessDate } from "../../../shared/time";
import { usePagedList, usePagedSearch } from "../../app/paging";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { Button, EmptyState, FilterBar, LoadingSkeleton, PageHeader, Section, ErrorText } from "../../components/shared";
import { tasksApi } from "../../services/tasks";
import { preparationApi } from "../../services/preparation";
import { T, useCopy } from "../../app/copy";
import { NewTaskDrawer, useActiveStaff, useUpcomingEvents } from "./task-form";
import { TaskTable } from "./task-table";
import { MultiFilter, type FilterState } from "../../components/filter-row";
import { RoundCheck } from "../../components/ui/round-check";
import "./tasks.css";

// Task lists (FLOW-59/60/61): the communal list at /tasks/all with filters and
// saved views (its rows are the shared task table, FLOW-345), and the event
// hub's Tasks section (the same table, FLOW-719). The dashboard at /tasks is in
// task-dashboard.tsx and the new-task form in task-form.tsx. The API enforces
// who sees what; these screens only hide what a person can't use.

const filterKeys = [
  "type",
  "status",
  "assigneeId",
  "overseerId",
  "eventId",
  "due",
  "unassigned",
  "mine",
  "includeDone",
] as const;

// The filters in the URL, so dashboard links, the back button and saved views
// all show the same list. Unknown values are dropped.
function filterFrom(params: URLSearchParams): TaskFilter {
  const raw = Object.fromEntries(
    filterKeys.flatMap((key) => {
      const value = params.get(key);
      return value ? [[key, value]] : [];
    }),
  );
  const parsed = taskFilterSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

// /tasks/all: the communal list (FLOW-59). Roles limited to their own tasks see
// those plus the open unassigned tasks (FLOW-272).
export function TaskList() {
  const nameTheseFiltersToSavePlaceholder = useCopy("task-lists.task-list.name-these-filters-to-save.placeholder", "Name these filters to save them as a view");
  const managerFilterLabel = useCopy("task-lists.task-list.manager-filter", "Manager");
  const { actor } = usePermissions();
  const [params, setParams] = useSearchParams();
  const staff = useActiveStaff();
  const events = useUpcomingEvents();
  const views = useResource(["tasks", "views"], () => tasksApi.views());
  const [adding, setAdding] = useState(false);
  const [viewName, setViewName] = useState("");
  const [error, setError] = useState("");
  // Everyone opens the list; roles limited to their own tasks also see the open
  // unassigned ones, which they can pick up (FLOW-272).
  const communal = actor ? taskScope(actor) === "all" : false;
  const filter: TaskFilter = filterFrom(params);
  const key = JSON.stringify(filter);
  // FLOW-703: the table's Search box searches every task on the server; it is
  // not part of the URL or a saved view.
  const { search, term } = usePagedSearch();
  const list = usePagedList(["tasks", "list", key, term], (cursor) =>
    tasksApi.list(filter, cursor, term),
  );
  const setFilter = (next: TaskFilter) => {
    const clean = Object.fromEntries(
      Object.entries(next).filter((entry): entry is [string, string] => !!entry[1]),
    );
    setParams(new URLSearchParams(clean), { replace: true });
  };
  // filterFrom checks the value when the URL is read back.
  const change = (field: keyof TaskFilter, value: string) =>
    setFilter({ ...filter, [field]: value || undefined } as TaskFilter);
  const matchingView = views.data?.find(
    (view) => JSON.stringify(view.filter) === JSON.stringify(filterFrom(params)),
  );
  const changeList = (field: "type" | "status" | "overseerId" | "eventId", values: string[]) =>
    setFilter({ ...filter, [field]: values.join(",") || undefined });
  // FLOW-586: what Clear resets; the saved views are the server's (FLOW-59).
  const filters: FilterState = { value: filter, empty: {}, apply: (value) => setFilter(filterFrom(new URLSearchParams(value as Record<string, string>))) };
  const saveView = async (e: FormEvent) => {
    e.preventDefault();
    if (!viewName.trim()) return;
    setError("");
    try {
      await tasksApi.saveView({ name: viewName.trim(), filter: filterFrom(params) });
      setViewName("");
      views.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const savedViews = (
    <span className="task-views">
      <Dropdown
        variant="filter"
        aria-label="Saved view"
        value={matchingView?.id ?? ""}
        onChange={(e) => {
          const view = views.data?.find((option) => option.id === e.target.value);
          setFilter(view ? view.filter : {});
        }}
      >
        <option value="">{matchingView ? "All tasks" : "Saved views"}</option>
        {views.data?.map((view) => (
          <option key={view.id} value={view.id}>
            {view.name}
          </option>
        ))}
      </Dropdown>
      <form className="task-inline-form" onSubmit={saveView}>
        <input
          aria-label="View name"
          placeholder={nameTheseFiltersToSavePlaceholder} data-copy-id="task-lists.task-list.name-these-filters-to-save.placeholder"
          maxLength={80}
          value={viewName}
          onChange={(e) => setViewName(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!viewName.trim()}>
          <T id="task-lists.task-list.save-view">Save view</T>
        </Button>
      </form>
      {matchingView && (
        <Button
          variant="destructive"
          onClick={async () => {
            setError("");
            try {
              await tasksApi.deleteView(matchingView.id);
              views.reload();
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <T id="task-lists.task-list.delete-view" values={{ name: matchingView.name }}>{"Delete view “{name}”"}</T>
        </Button>
      )}
    </span>
  );
  return (
    <>
      <TrailBackLink to="/tasks">
        <T id="task-lists.task-list.tasks">← Tasks</T>
      </TrailBackLink>
      <PageHeader pageKey="tasks.all"
        title={communal ? <T id="task-lists.task-list.team-tasks">Team tasks</T> : <T id="task-lists.task-list.all-tasks">All tasks</T>}
        subtitle={
          communal
            ? <T id="task-lists.task-list.every-open-task-on-the">Every open task on the team. Claim one to take it on.</T>
            : <T id="task-lists.task-list.your-tasks-and-the-open">{"Your tasks and the open unassigned ones. Pick one up to take it on."}</T>
        }
      >
        <Button onClick={() => setAdding(true)}><T id="task-lists.task-list.new-task">New task</T></Button>
      </PageHeader>
      <ErrorText message={error} />
      <PageGrid pageKey="tasks.all">
      <Block id="list" name="Task list" h={24}>
      {/* FLOW-586: the filters sit in the task table; its server-kept saved
          views are on the right of the filter row. */}
      <FilterBar table="tasks.all.table" state={filters} views={false} actions={savedViews}>
        <Dropdown
          aria-label="Whose tasks"
          value={filter.mine ?? ""}
          onChange={(e) => change("mine", e.target.value)}
        >
          <option value="">Everyone's</option>
          <option value="true">Mine</option>
        </Dropdown>
        <MultiFilter label="Type" value={taskFilterValues(filter.type)} onChange={(values) => changeList("type", values)}
          options={taskTypes.map((option) => ({ value: option, label: taskTypeLabels[option] }))} />
        <MultiFilter label="Assignee"
          value={[...(filter.unassigned ? ["none"] : []), ...taskFilterValues(filter.assigneeId)]}
          onChange={(values) => setFilter({
            ...filter,
            assigneeId: values.filter((value) => value !== "none").join(",") || undefined,
            unassigned: values.includes("none") ? "true" : undefined,
          })}
          options={[{ value: "none", label: "Unassigned" }, ...staff.map((member) => ({ value: member.id, label: member.name }))]} />
        <MultiFilter label={managerFilterLabel} value={taskFilterValues(filter.overseerId)} onChange={(values) => changeList("overseerId", values)}
          options={staff.map((member) => ({ value: member.id, label: member.name }))} />
        <MultiFilter label="Event" value={taskFilterValues(filter.eventId)} onChange={(values) => changeList("eventId", values)}
          options={events.map((option: FlowEvent) => ({ value: option.id, label: `${option.title} (${formatBusinessDate(option.date)})` }))} />
        <Dropdown
          aria-label="Due"
          value={filter.due ?? ""}
          onChange={(e) => change("due", e.target.value)}
        >
          <option value="">Any due date</option>
          {taskDueBuckets.map((option) => (
            <option key={option} value={option}>
              {taskDueBucketLabels[option]}
            </option>
          ))}
        </Dropdown>
        {/* None chosen: the open tasks, and the done ones with Include done. */}
        <MultiFilter label="Status" value={taskFilterValues(filter.status)} onChange={(values) => changeList("status", values)}
          options={taskStatuses.map((option) => ({ value: option, label: taskStatusLabels[option] }))} />
        {!filter.status && (
          <label className="checkbox-filter">
            <RoundCheck checked={Boolean(filter.includeDone)} onChange={(e) => change("includeDone", e.target.checked ? "true" : "")} />
            <T id="task-lists.task-list.include-done">Include done</T>
          </label>
        )}
      </FilterBar>
      {list.error ? (
        <ErrorText message={list.error} />
      ) : !list.data ? (
        <LoadingSkeleton />
      ) : list.data.length || term || search.value || list.refreshing ? (
        // The same task table as the Tasks subtab's cards (FLOW-345 Q1). With a
        // search it stays, so its box can be cleared.
        <div role="region" aria-label="Tasks">
          <TaskTable tasks={list.data} staff={staff} copyKey="tasks.all.table" onChanged={list.reload} onError={setError} paging={list} search={search} />
        </div>
      ) : (
        <EmptyState title={<T id="task-lists.task-list.no-tasks">No tasks</T>} description={<T id="task-lists.task-list.no-tasks-match-these-filters">No tasks match these filters.</T>} />
      )}
      </Block>
      </PageGrid>
      {adding && (
        <NewTaskDrawer open onClose={() => setAdding(false)} onCreated={list.reload} />
      )}
    </>
  );
}

// The event hub's Tasks section: the event's tasks, adding one, and applying a
// task template (FLOW-62) for people who delegate.
export function EventTasksSection({ event }: { event: FlowEvent }) {
  const { actor, can } = usePermissions();
  const communal = actor ? taskScope(actor) === "all" : false;
  const filter: TaskFilter = {
    eventId: event.id,
    includeDone: "true",
    ...(communal ? {} : { mine: "true" as const }),
  };
  const list = usePagedList(["tasks", "event", event.id, communal], (cursor) =>
    tasksApi.list(filter, cursor),
  );
  const pull = useResource(["event-pull-list", event.id], () => preparationApi.pullList(event.id));
  // FLOW-275: task fields are edited in place here too, as on All tasks. Staff
  // (the assignee and manager choices) load only once the event has tasks, so an
  // event page without tasks makes no extra request.
  const staff = useActiveStaff(Boolean(list.data?.length));
  const tbdPullLines = pull.data?.lists.flatMap((each) => each.lines).filter((line) => line.tbd) ?? [];
  const delegates = can("tasks.delegate");
  const templates = useResource(["tasks", "templates"], () => tasksApi.templates(), {
    enabled: delegates,
  });
  const [template, setTemplate] = useState("");
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const apply = async () => {
    setError("");
    setMessage("");
    try {
      const result = await tasksApi.applyTemplate(template, event.id);
      setMessage(
        `Added ${result.created.length} task${result.created.length === 1 ? "" : "s"}` +
          (result.skipped ? `; ${result.skipped} already on this event.` : "."),
      );
      list.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Section
      title={<T id="task-lists.event-tasks-section.tasks">Tasks</T>}
      action={
        <Button onClick={() => setAdding(true)}>
          <T id="task-lists.event-tasks-section.add-task">Add task</T>
        </Button>
      }
    >
      {delegates && (templates.data?.length ?? 0) > 0 && (
        <div className="task-inline-form">
          <Dropdown
            aria-label="Task template"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          >
            <option value="">Choose a task template</option>
            {templates.data?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Dropdown>
          <Button variant="outline" disabled={!template} onClick={() => void apply()}>
            <T id="task-lists.event-tasks-section.apply-template">Apply template</T>
          </Button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <ErrorText message={error} />
      {tbdPullLines.length > 0 && <p role="alert" className="warning-message">
        <T id="task-lists.event-tasks-section.production-list-pull-quantity-tbd">{"Production list: pull quantity TBD for "}</T>{tbdPullLines.map((line) => line.name).join(", ")}.
      </p>}
      {list.data?.filter((task) => task.type === "production" && task.status !== "done" && !task.assignees.length)
        .map((task) => <p key={task.id} role="alert" className="warning-message">
          {task.title.toLowerCase().includes("balloon arch")
            ? <T id="task-lists.event-tasks-section.who-is-building-the-balloon">Who is building the balloon arch?</T>
            : <T id="task-lists.event-tasks-section.who-is-assigned-to" values={{ title: task.title }}>{"Who is assigned to {title}?"}</T>}
        </p>)}
      {list.error ? (
        <ErrorText message={list.error} />
      ) : !list.data ? (
        <LoadingSkeleton />
      ) : list.data.length ? (
        // FLOW-719: the shared task table (FLOW-345) with its column headers;
        // the event's own column is left out.
        <div role="region" aria-label="Event tasks">
          <TaskTable tasks={list.data} staff={staff} copyKey="events.operations.tasks" onChanged={list.reload} onError={setError}
            paging={list} hidden={["eventTitle", "priority", "managers", "type", "position"]} />
        </div>
      ) : (
        <p className="task-empty"><T id="task-lists.event-tasks-section.no-tasks-on-this-event">No tasks on this event yet.</T></p>
      )}
      {/* Mounted only when open: its staff and event pickers load nothing until then. */}
      {adding && (
        <NewTaskDrawer
          open
          onClose={() => setAdding(false)}
          onCreated={list.reload}
          eventId={event.id}
        />
      )}
    </Section>
  );
}

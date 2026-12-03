import { TimeInput } from "../../components/shared/time-input";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { Dropdown } from "../../components/ui/Dropdown";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Check, Ellipsis, Eye, EyeOff, GripVertical, Pencil, Plus, Printer, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import type { FlowEvent } from "../../../shared/core-records";
import type { RegeneratePreview } from "../../../shared/planning";
import type { PlanningProgress } from "../../../shared/planning";
import {
  planningStepStatusLabels,
} from "../../../shared/planning";
import {
  isPullLineChecked,
  pullGroupOf,
  pullItemSuggestions,
  pullStatuses,
  pullStatusLabels,
  pullSuggestionLabels,
  searchPullGroups,
  toggledPullStatus,
  type PullGroupLayout,
  type PullLine,
  type PullLineInput,
  type PullLineUpdate,
  type PullList,
  type PullStatus,
} from "../../../shared/pull-list";
import type { KitchenMenu } from "../../../shared/kitchen-menu";
import { useResource } from "../../app/useResource";
import { Button, ConfirmationDialog, FormField, LoadingSkeleton, Section, ErrorText } from "../../components/shared";
import { preparationApi } from "../../services/preparation";
import { allPages, inventoryApi, recipesApi, sectionsApi } from "../../services/core";
import { staffApi } from "../../services/staff";
import { tasksApi } from "../../services/tasks";
import { utcToBusinessTime } from "../../../shared/time";
import { date, time } from "./event-format";
import "./event-preparation.css";
import { RoundCheck } from "../../components/ui/round-check";
import { Plural, T, useCopy, LabelT, joined } from "../../app/copy";

// Start planning, the pull list and the kitchen menu (FLOW-133/134/137).

const useAction = () => {
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return { error, run };
};

function RefreshPlanningOutput({ eventId, output, onChanged }: {
  eventId: string;
  output: PlanningProgress["staleOutputs"][number];
  onChanged: () => void;
}) {
  const [preview, setPreview] = useState<RegeneratePreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (output.kind === "pull_list" || output.kind === "kitchen_menu") return null;
  const kind = output.kind;
  return <div className="regen-preview">
    <Button variant="outline" disabled={busy} onClick={async () => {
      setError(""); setBusy(true);
      try { setPreview(await preparationApi.previewPlanningOutput(eventId, kind)); }
      catch (cause) { setError((cause as Error).message); }
      finally { setBusy(false); }
    }}><T id="event-preparation.refresh-planning-output.preview-regeneration" values={{ replaceAll: <LabelT id="labels.planning-output-kind" value={kind}>{kind.replaceAll("_", " ")}</LabelT> }}>{"Preview {replaceAll} regeneration"}</T></Button>
    <ErrorText message={error} />
    {preview && <div role="region" aria-label={`${kind} regeneration preview`}>
      {preview.upToDate ? <p><T id="event-preparation.refresh-planning-output.no-derived-values-changed-manual">No derived values changed. Manual entries will be kept.</T></p> : <ul>
        {preview.changes.map((change, index) => <li key={`${change.label}:${index}`}>
          {change.label}: {change.current ?? "—"} → {change.generated ?? "—"}
        </li>)}
      </ul>}
      <Button disabled={busy} onClick={async () => {
        setError(""); setBusy(true);
        try {
          await preparationApi.regeneratePlanningOutput(eventId, kind, output.staleAt);
          setPreview(null); onChanged();
        } catch (cause) { setError((cause as Error).message); }
        finally { setBusy(false); }
      }}><T id="event-preparation.refresh-planning-output.regenerate">Regenerate</T></Button>
      <Button variant="outline" onClick={() => setPreview(null)}><T id="event-preparation.refresh-planning-output.cancel">Cancel</T></Button>
    </div>}
  </div>;
}

// The regenerate flow (FLOW-133 AC3): preview what would change, optionally discard
// manual edits, then confirm.
function RegenerateButton({
  label,
  preview,
  apply,
}: {
  label: ReactNode;
  preview: (discardEdits: boolean) => Promise<RegeneratePreview>;
  apply: (discardEdits: boolean) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [result, setResult] = useState<RegeneratePreview | null>(null);
  const [error, setError] = useState("");
  const load = async (discardEdits: boolean) => {
    setError("");
    try {
      setResult(await preview(discardEdits));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const kinds = { added: "Add", changed: "Change", removed: "Remove", kept: "Keep" } as const;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setDiscard(false);
          setResult(null);
          setOpen(true);
          void load(false);
        }}
      >
        <RefreshCw size={14} />
        {label}
      </Button>
      {open && (
        <div className="regen-preview" role="region" aria-label="Regeneration preview">
          <strong>{label}</strong>
          <ErrorText message={error} />
          <label>
            <RoundCheck
              checked={discard}
              onChange={(e) => {
                setDiscard(e.target.checked);
                void load(e.target.checked);
              }}
            /><T id="event-preparation.regenerate-button.discard-manual-edits-and-removals">{" Discard manual edits and removals"}</T>
          </label>
          {!result ? (
            <p className="muted"><T id="event-preparation.regenerate-button.checking">Checking…</T></p>
          ) : result.upToDate ? (
            <p><T id="event-preparation.regenerate-button.already-up-to-date-nothing">Already up to date. Nothing would change.</T></p>
          ) : (
            <ul>
              {result.changes.map((change, index) => (
                <li key={index} data-kind={change.kind}>
                  <strong>{kinds[change.kind]}</strong> {change.label}
                  <small>
                    {change.current && <T id="event-preparation.regenerate-button.now" values={{ current: change.current }}>{" now {current}"}</T>}
                    {change.generated && ` → ${change.generated}`}
                    {change.kind === "kept" &&
                      (change.reason === "removed"
                        ? <T id="event-preparation.regenerate-button.removed-by-hand-kept">{" (removed by hand, kept)"}</T>
                        : <T id="event-preparation.regenerate-button.edited-by-hand-kept">{" (edited by hand, kept)"}</T>)}
                  </small>
                </li>
              ))}
            </ul>
          )}
          <span className="page-actions">
            <Button
              disabled={!result || result.upToDate}
              onClick={async () => {
                try {
                  await apply(discard);
                  setOpen(false);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <T id="event-preparation.regenerate-button.regenerate">Regenerate</T>
            </Button>
            <Button variant="outline" onClick={() => setOpen(false)}>
              <T id="event-preparation.regenerate-button.cancel">Cancel</T>
            </Button>
          </span>
        </div>
      )}
    </>
  );
}

// --- Planning -------------------------------------------------------------------

export function EventPlanningProgressSection({
  event,
  onStarted,
}: {
  event: FlowEvent;
  onStarted: () => void;
}) {
  const progress = useResource(["event-planning-progress", event.id], () =>
    preparationApi.progress(event.id),
  );
  const { error, run } = useAction();
  const [confirm, setConfirm] = useState(false);
  if (progress.error)
    return (
      <Section title={<T id="event-preparation.event-planning-progress-section.planning">Planning</T>}>
        <ErrorText message={progress.error} />
      </Section>
    );
  if (!progress.data) return <LoadingSkeleton />;
  const data: PlanningProgress = progress.data;
  return (
    <Section
      title={<T id="event-preparation.event-planning-progress-section.planning">Planning</T>}
      action={
        data.canStart && (
          <Button onClick={() => setConfirm(true)}><T id="event-preparation.event-planning-progress-section.start-planning">Start planning</T></Button>
        )
      }
    >
      <ErrorText message={error} />
      <PageGrid pageKey="events.preparation">
      <Block id="progress" name="Planning progress" h={12}>
      {!data.started ? (
        <p className="muted">
          <T id="event-preparation.event-planning-progress-section.planning-hasn-t-started-starting">{"Planning hasn't started. Starting moves the event to Preparation and builds the pull list and kitchen menu from the mapped proposal."}</T>
        </p>
      ) : (
        <>
          <ul className="planning-steps">
            {data.steps.map((step) => (
              <li key={step.step} data-status={step.status}>
                <span>{step.label}</span>
                <span className="badge neutral"><LabelT id="labels.planning-step-status" value={step.status}>{planningStepStatusLabels[step.status]}</LabelT></span>
                {step.detail && <small>{step.detail}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
      </Block>
      {data.started && <Block id="review" name="Planning output review" h={10}>
          {data.staleOutputs.length > 0 && <div role="status" className="warning-message">
            <strong><T id="event-preparation.event-planning-progress-section.planning-outputs-need-review">Planning outputs need review</T></strong>
            <ul>{data.staleOutputs.map((output) => <li key={output.kind}>
              <LabelT id="labels.planning-output-kind" value={output.kind}>{output.kind.replaceAll("_", " ")}</LabelT>: {output.cause}.
              {(output.kind === "pull_list" || output.kind === "kitchen_menu") && <T id="event-preparation.event-planning-progress-section.use-the-regenerate-button-in">{" Use the Regenerate button in that section to preview the diff and keep manual edits."}</T>}
            </li>)}</ul>
            {data.canRegenerate && data.staleOutputs.map((output) => <RefreshPlanningOutput
              key={output.kind} eventId={event.id} output={output} onChanged={progress.reload} />)}
          </div>}
          {data.complete ? (
            <p><T id="event-preparation.event-planning-progress-section.planning-is-complete">Planning is complete.</T></p>
          ) : (
            <Button variant="outline" onClick={() => void run(async () => progress.replace(await preparationApi.progress(event.id)))}>
              <RefreshCw size={14} />
              <T id="event-preparation.event-planning-progress-section.refresh-progress">Refresh progress</T>
            </Button>
          )}
      </Block>}
      </PageGrid>
      <ConfirmationDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={<T id="event-preparation.event-planning-progress-section.start-planning-2">Start planning?</T>}
        onConfirm={async () => {
          progress.replace(await preparationApi.start(event.id));
          setConfirm(false);
          onStarted();
        }}
      >
        <T id="event-preparation.event-planning-progress-section.will-move-to-preparation-and" values={{ title: event.title }}>{"{title} will move to Preparation and its planning steps will run in the background."}</T>
      </ConfirmationDialog>
    </Section>
  );
}

// --- Pull list ------------------------------------------------------------------

// FLOW-478: every line or card warning is a yellow icon. Its reason shows on
// hover or keyboard focus and names the icon for screen readers.
export function PullWarning({ kind, children }: { kind?: "tbd" | "unlinked" | "short"; children: ReactNode }) {
  const id = useId();
  return (
    <span className="pull-warn" data-warning={kind}>
      <span className="pull-warn-icon" tabIndex={0} role="img" aria-labelledby={id}>
        <TriangleAlert size={14} aria-hidden />
      </span>
      <span id={id} role="tooltip" className="pull-warn-tip">{children}</span>
    </span>
  );
}

function PullCardWarning({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="warning-message pull-card-warning">
      <TriangleAlert size={14} aria-hidden className="pull-warn-glyph" />
      <span>{children}</span>
    </p>
  );
}

type PullItemOption = { id: string; name: string; kind: string; subtype: string | null; totalQuantity: number };

// FLOW-478: the add row. Category above, then quantity | item | notes | Add.
// Typing an item lists matching Inventory items; arrow keys move the highlight
// and Enter or a click picks it. Enter with nothing highlighted adds the line and
// focus goes back to the quantity for the next one.
export function PullAddRow({
  groups,
  inventory,
  onAdd,
}: {
  groups: { group: string; label: string }[];
  inventory: PullItemOption[];
  onAdd: (input: PullLineInput) => Promise<boolean>;
}) {
  const qtyPlaceholder = useCopy("event-preparation.event-pull-list-section.qty.placeholder", "Qty");
  const itemPlaceholder = useCopy("event-preparation.pull-add-row.item.placeholder", "Item name");
  const notesPlaceholder = useCopy("event-preparation.pull-add-row.notes.placeholder", "Notes");
  const [group, setGroup] = useState("kitchen_equipment");
  // The Category the person chose since the last add wins over the item's group.
  const [groupChosen, setGroupChosen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [name, setName] = useState("");
  const [item, setItem] = useState<PullItemOption | null>(null);
  const [notes, setNotes] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [busy, setBusy] = useState(false);
  const quantityRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const suggestions = open ? pullItemSuggestions(inventory, name) : [];
  const active = highlight >= 0 && highlight < suggestions.length ? highlight : -1;
  const category = groups.some((option) => option.group === group) ? group : (groups[0]?.group ?? group);
  const pick = (option: PullItemOption) => {
    setItem(option);
    setName(option.name);
    setOpen(false);
    setHighlight(-1);
    if (!groupChosen) setGroup(pullGroupOf(option));
  };
  const submit = async () => {
    if (busy || (!item && !name.trim())) return;
    const parsed = quantity.trim() === "" ? null : Number(quantity);
    setBusy(true);
    const added = await onAdd({
      group: category,
      itemId: item?.id ?? null,
      name: item ? "" : name.trim(),
      quantity: parsed !== null && Number.isFinite(parsed) ? parsed : null,
      notes: notes.trim(),
    });
    setBusy(false);
    if (!added) return;
    setQuantity("");
    setName("");
    setItem(null);
    setNotes("");
    setGroupChosen(false);
    setOpen(false);
    setHighlight(-1);
    quantityRef.current?.focus();
  };
  return (
    <form
      className="pull-add pull-add-line"
      aria-label="Add a line"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <span className="pull-add-category">
        <span className="pull-add-category-label"><T id="event-preparation.pull-add-row.category">Category</T></span>
        <Dropdown
          aria-label="Category"
          value={category}
          onChange={(e) => {
            setGroup(e.target.value);
            setGroupChosen(true);
          }}
        >
          {groups.map((option) => (
            <option key={option.group} value={option.group}>
              {option.label}
            </option>
          ))}
        </Dropdown>
      </span>
      <span className="pull-add-row">
        <input
          ref={quantityRef}
          className="pull-quantity"
          aria-label="New line quantity"
          placeholder={qtyPlaceholder} data-copy-id="event-preparation.event-pull-list-section.qty.placeholder"
          inputMode="decimal"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <span className="pull-add-item">
          <input
            role="combobox"
            aria-label="New line item"
            aria-autocomplete="list"
            aria-expanded={suggestions.length > 0}
            aria-controls={listId}
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            maxLength={200}
            placeholder={itemPlaceholder} data-copy-id="event-preparation.pull-add-row.item.placeholder"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setItem(null);
              setOpen(true);
              setHighlight(pullItemSuggestions(inventory, e.target.value).length ? 0 : -1);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && suggestions.length) {
                e.preventDefault();
                setHighlight((active + 1) % suggestions.length);
              } else if (e.key === "ArrowUp" && suggestions.length) {
                e.preventDefault();
                setHighlight(active <= 0 ? suggestions.length - 1 : active - 1);
              } else if (e.key === "Enter" && active >= 0) {
                e.preventDefault();
                pick(suggestions[active]);
              } else if (e.key === "Escape" && suggestions.length) {
                e.preventDefault();
                setOpen(false);
                setHighlight(-1);
              }
            }}
            onBlur={() => setOpen(false)}
          />
          {suggestions.length > 0 && (
            <ul id={listId} role="listbox" aria-label="Inventory items" className="pull-suggestions">
              {suggestions.map((option, index) => (
                <li
                  key={option.id}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => pick(option)}
                >
                  <span>{option.name}</span>
                  <small><T id="event-preparation.pull-add-row.on-hand" values={{ count: option.totalQuantity }}>{"{count} on hand"}</T></small>
                </li>
              ))}
            </ul>
          )}
        </span>
        <input
          className="pull-notes"
          aria-label="New line notes"
          maxLength={1000}
          placeholder={notesPlaceholder} data-copy-id="event-preparation.pull-add-row.notes.placeholder"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={busy}>
          <Plus size={14} />
          <T id="event-preparation.pull-add-row.add">Add</T>
        </Button>
      </span>
    </form>
  );
}

function PullLineRow({
  eventId,
  line,
  list,
  sections,
  change,
}: {
  eventId: string;
  line: PullLine;
  list: PullList;
  sections: { id: string; name: string; archivedAt: string | null }[];
  change: (action: () => Promise<PullList>) => Promise<void>;
}) {
  const tbdPlaceholder = useCopy("event-preparation.event-pull-list-section.tbd.placeholder", "TBD");
  const unloadPlaceholder = useCopy("event-preparation.event-pull-list-section.unload.placeholder", "Unload at (buffet, bar…)");
  const notesPlaceholder = useCopy("event-preparation.pull-line-row.notes.placeholder", "Notes");
  const [details, setDetails] = useState(false);
  const manage = list.can.manage;
  const checked = isPullLineChecked(line.status);
  const stamped = line.statusAt ? utcToBusinessTime(new Date(line.statusAt)) : null;
  const checkedBy = checked && line.statusBy && stamped
    ? `${pullStatusLabels[line.status]} by ${line.statusBy}, ${date(stamped.date)} ${time(stamped.time)}`
    : undefined;
  const update = (input: PullLineUpdate) => void change(() => preparationApi.updatePullLine(eventId, line.id, input));
  return (
    <li data-status={line.status} data-checked={checked || undefined} data-tbd={line.tbd || undefined}>
      <button
        type="button"
        className="pull-check"
        aria-pressed={checked}
        aria-label={`Cross off ${line.name}`}
        title={checkedBy}
        disabled={!list.can.check}
        onClick={() => void change(() => preparationApi.setPullStatus(eventId, line.id, toggledPullStatus(line.status)))}
      >
        {checked && <Check size={14} aria-hidden />}
      </button>
      {manage ? (
        <input
          className="pull-quantity"
          aria-label={`Quantity of ${line.name}`}
          inputMode="decimal"
          placeholder={tbdPlaceholder} data-copy-id="event-preparation.event-pull-list-section.tbd.placeholder"
          defaultValue={line.quantity ?? ""}
          onBlur={(e) => {
            const text = e.target.value.trim();
            const next = text === "" ? null : Number(text);
            if (next !== null && !Number.isFinite(next)) return;
            if (next !== line.quantity) update({ quantity: next });
          }}
        />
      ) : (
        <span className="pull-quantity">{line.quantity ?? <T id="event-preparation.event-pull-list-section.tbd">TBD</T>}</span>
      )}
      <span className="pull-name">
        <span className="pull-item">{line.name}</span>
        {line.tbd && (
          <PullWarning kind="tbd"><T id="event-preparation.pull-line-row.no-quantity-yet-tbd">No quantity yet (TBD).</T></PullWarning>
        )}
        {line.itemId === null && (
          <PullWarning kind="unlinked"><T id="event-preparation.pull-line-row.not-linked-to-an-inventory">{"Not linked to an Inventory item, so its stock isn't checked or held."}</T></PullWarning>
        )}
        {line.shortfall !== null && (
          <PullWarning kind="short">
            <T id="event-preparation.event-pull-list-section.short" values={{ shortfall: line.shortfall }}>{"{shortfall} short. "}</T>
            {joined(line.suggestions.map((s) => <LabelT id="labels.pull-suggestion" value={s}>{pullSuggestionLabels[s]}</LabelT>))}
          </PullWarning>
        )}
      </span>
      {manage ? (
        <input
          className="pull-notes"
          aria-label={`Notes for ${line.name}`}
          maxLength={1000}
          placeholder={notesPlaceholder} data-copy-id="event-preparation.pull-line-row.notes.placeholder"
          defaultValue={line.notes}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next !== line.notes) update({ notes: next });
          }}
        />
      ) : (
        <span className="pull-notes">{line.notes}</span>
      )}
      {manage ? (
        <Button
          variant="ghost"
          aria-label={`More for ${line.name}`}
          aria-expanded={details}
          onClick={() => setDetails(!details)}
        >
          <Ellipsis size={14} />
        </Button>
      ) : (
        line.canRemove && (
          <Button
            variant="destructive-ghost"
            aria-label={`Remove ${line.name}`}
            onClick={() => void change(() => preparationApi.removePullLine(eventId, line.id))}
          >
            <Trash2 size={14} />
          </Button>
        )
      )}
      {manage && details && (
        <div className="pull-line-details" role="group" aria-label={`Details of ${line.name}`}>
          <Dropdown
            aria-label={`Section of ${line.name}`}
            value={line.sectionId ?? ""}
            onChange={(e) => update({ sectionId: e.target.value || null })}
          >
            <option value="">No section</option>
            {sections.filter((section) => !section.archivedAt || section.id === line.sectionId)
              .map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
          </Dropdown>
          {/* FLOW-361: where it is unloaded on site, the BEO pull list's Unload. */}
          <input
            className="pull-unload"
            aria-label={`Unload ${line.name} at`}
            maxLength={100}
            placeholder={unloadPlaceholder} data-copy-id="event-preparation.event-pull-list-section.unload.placeholder"
            defaultValue={line.unload}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next !== line.unload) update({ unload: next });
            }}
          />
          <label className="pull-setup-day">
            <RoundCheck
              aria-label={`Setup day for ${line.name}`}
              defaultChecked={line.setupDay}
              onChange={(e) => update({ setupDay: e.target.checked })}
            />
            <T id="event-preparation.event-pull-list-section.setup-day">Setup day</T>
          </label>
          <Dropdown
            aria-label={`Status of ${line.name}`}
            value={line.status}
            onChange={(e) => void change(() => preparationApi.setPullStatus(eventId, line.id, e.target.value as PullStatus))}
          >
            {pullStatuses.map((status) => (
              <option key={status} value={status}>
                {pullStatusLabels[status]}
              </option>
            ))}
          </Dropdown>
          {/* FLOW-440: move the line to another group. */}
          <Dropdown
            aria-label={`Group of ${line.name}`}
            value={line.group}
            onChange={(e) => update({ group: e.target.value })}
          >
            {list.groups.map((option) => <option key={option.group} value={option.group}>{option.label}</option>)}
          </Dropdown>
          {line.statusBy && line.statusAt && (
            <small className="muted">
              <T id="event-preparation.event-pull-list-section.status-by" values={{ status: <LabelT id="labels.pull-status" value={line.status}>{pullStatusLabels[line.status]}</LabelT>, statusBy: line.statusBy }}>{"{status} by {statusBy}"}</T>
              {stamped && ` · ${date(stamped.date)} ${time(stamped.time)}`}
            </small>
          )}
          <Button
            variant="destructive-ghost"
            aria-label={`Remove ${line.name}`}
            onClick={() => void change(() => preparationApi.removePullLine(eventId, line.id))}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      )}
    </li>
  );
}

// FLOW-478: the card is a checklist (search, one row per line, the check
// crosses a line off, the add row at the bottom). FLOW-479: only the Admin
// gets the group tools, Regenerate, the schedule and the ⋯ details; everyone
// else who can see the event searches, checks lines off and adds lines.
export function EventPullListSection({ event }: { event: FlowEvent }) {
  const searchPlaceholder = useCopy("event-preparation.event-pull-list-section.search.placeholder", "Search items or notes");
  const groupNamePlaceholder = useCopy("event-preparation.event-pull-list-section.group-name.placeholder", "New group (e.g. Linens)");
  const list = useResource(["event-pull-list", event.id], () => preparationApi.pullList(event.id));
  const sections = useResource(["inventory-sections"], () => sectionsApi.list());
  const staff = useResource(["staff"], () => staffApi.list());
  // FLOW-378: suggestions come from the current Inventory List (the master
  // list; the API leaves archived items out). Services aren't pulled.
  const items = useResource(
    ["inventory-items", "master"],
    () => allPages((cursor) => inventoryApi.list({ list: "master" }, cursor)),
    { reference: true },
  );
  const inventory = (items.data ?? []).filter((item) => item.kind !== "service");
  const { error, run } = useAction();
  const [search, setSearch] = useState("");
  // FLOW-440: hidden groups, adding and renaming groups, and dragging one.
  const [showHidden, setShowHidden] = useState(false);
  const [newGroup, setNewGroup] = useState("");
  const [renaming, setRenaming] = useState<{ key: string; name: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  if (list.error)
    return (
      <Section title={<T id="event-preparation.event-pull-list-section.pull-list">Pull list</T>}>
        <ErrorText message={list.error} />
      </Section>
    );
  if (!list.data) return <LoadingSkeleton />;
  const data: PullList = list.data;
  const manage = data.can.manage;
  const change = (action: () => Promise<PullList>) => run(async () => list.replace(await action()));
  const lines = data.groups.flatMap((group) => group.lines);
  // FLOW-440: every layout change saves the whole order, so the first reorder
  // also pins the groups that were in default order.
  const orderKeys = data.groups.map((group) => group.group);
  const saveLayout = (next: Partial<PullGroupLayout>) =>
    void change(() => preparationApi.setPullGroups(event.id, { ...data.layout, order: orderKeys, ...next }));
  const moveGroupTo = (key: string, target: number) => {
    const keys = orderKeys.filter((other) => other !== key);
    keys.splice(Math.max(0, Math.min(target, keys.length)), 0, key);
    saveLayout({ order: keys });
  };
  const setHidden = (key: string, hidden: boolean) =>
    saveLayout({ hidden: hidden ? [...data.layout.hidden, key] : data.layout.hidden.filter((other) => other !== key) });
  const hiddenCount = data.groups.filter((group) => group.hidden).length;
  const searching = search.trim() !== "";
  const shownGroups = searchPullGroups(data.groups.filter((group) => showHidden || !group.hidden), search);
  const addLine = async (input: PullLineInput) => {
    let added = false;
    await run(async () => {
      list.replace(await preparationApi.addPullLine(event.id, input));
      added = true;
    });
    return added;
  };
  return (
    <Section
      title={<T id="event-preparation.event-pull-list-section.pull-list">Pull list</T>}
      action={
        <span className="page-actions">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer size={14} />
            <T id="event-preparation.event-pull-list-section.print">Print</T>
          </Button>
          {manage && (
            <RegenerateButton
              label={<T id="event-preparation.event-pull-list-section.regenerate-pull-list">Regenerate pull list</T>}
              preview={(discard) => preparationApi.previewPull(event.id, discard)}
              apply={(discard) => change(() => preparationApi.regeneratePull(event.id, discard))}
            />
          )}
        </span>
      }
    >
      <ErrorText message={error} />
      {!data.exists && <p className="muted"><T id="event-preparation.event-pull-list-section.no-pull-list-yet-start">No pull list yet. Start planning or add a line.</T></p>}
      {data.missingSchedule && (
        <PullCardWarning>
          <T id="event-preparation.event-pull-list-section.readiness-check-missing-schedule-set">Readiness check: Missing schedule — set the pull date, time and puller.</T>
        </PullCardWarning>
      )}
      {data.tbdCount > 0 && (
        <PullCardWarning>
          <Plural id="event-preparation.event-pull-list-section.lines-need-a-quantity" count={data.tbdCount} one="{count} line needs a quantity." other="{count} lines need a quantity." />
        </PullCardWarning>
      )}
      {manage && (
        <div className="form-grid pull-schedule">
          <FormField label={<T id="event-preparation.event-pull-list-section.start-pulling-date">Start pulling (date)</T>}>
            <input
              type="date"
              value={data.scheduledDate ?? ""}
              onChange={(e) =>
                void change(() =>
                  preparationApi.schedulePull(event.id, {
                    date: e.target.value || null,
                    time: e.target.value ? (data.scheduledTime ?? "09:00") : null,
                    pullerId: data.pullerId,
                  }),
                )
              }
            />
          </FormField>
          <FormField label={<T id="event-preparation.event-pull-list-section.start-pulling-time">Start pulling (time)</T>}>
            <TimeInput
              value={data.scheduledTime ?? ""}
              onChange={(e) =>
                void change(() =>
                  preparationApi.schedulePull(event.id, {
                    date: e.target.value ? (data.scheduledDate ?? event.date) : null,
                    time: e.target.value || null,
                    pullerId: data.pullerId,
                  }),
                )
              }
            />
          </FormField>
          <FormField label={<T id="event-preparation.event-pull-list-section.puller">Puller</T>}>
            <Dropdown
              value={data.pullerId ?? ""}
              onChange={(e) =>
                void change(() =>
                  preparationApi.schedulePull(event.id, {
                    date: data.scheduledDate,
                    time: data.scheduledTime,
                    pullerId: e.target.value || null,
                  }),
                )
              }
            >
              <option value="">Nobody</option>
              {(staff.data ?? [])
                .filter((member) => member.active || member.id === data.pullerId)
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
            </Dropdown>
          </FormField>
        </div>
      )}
      {!manage && data.scheduledAt && (
        <p>
          <T id="event-preparation.event-pull-list-section.pulling-starts-at" values={{ date: date(data.scheduledDate!), scheduledTime: time(data.scheduledTime), value: data.pullerName ? ` · ${data.pullerName}` : "" }}>{"Pulling starts {date} at {scheduledTime}{value}"}</T>
        </p>
      )}
      <input
        type="search"
        className="pull-search"
        aria-label="Search the pull list"
        placeholder={searchPlaceholder} data-copy-id="event-preparation.event-pull-list-section.search.placeholder"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {searching && shownGroups.length === 0 && (
        <p className="muted"><T id="event-preparation.event-pull-list-section.no-lines-match">No lines match.</T></p>
      )}
      {shownGroups.map((group) => (
        <div
          key={group.group}
          className="pull-group"
          data-group={group.group}
          data-hidden={group.hidden || undefined}
          data-dragging={dragging === group.group || undefined}
          onDragOver={manage && dragging ? (e) => e.preventDefault() : undefined}
          onDrop={manage && dragging ? (e) => {
            e.preventDefault();
            if (dragging !== group.group) moveGroupTo(dragging, orderKeys.indexOf(group.group));
            setDragging(null);
          } : undefined}
        >
          <div className="pull-group-head">
            {manage && (
              <span
                className="pull-group-grip"
                draggable
                role="img"
                aria-label={`Drag ${group.label}`}
                onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragging(group.group); }}
                onDragEnd={() => setDragging(null)}
              >
                <GripVertical size={14} />
              </span>
            )}
            {renaming?.key === group.group ? (
              <form
                className="pull-group-rename"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = renaming.name.trim();
                  setRenaming(null);
                  if (name && name !== group.label)
                    saveLayout({ custom: data.layout.custom.map((custom) => custom.id === group.group ? { ...custom, name } : custom) });
                }}
              >
                <input
                  aria-label={`Name of ${group.label}`}
                  maxLength={60}
                  autoFocus
                  value={renaming.name}
                  onChange={(e) => setRenaming({ key: group.group, name: e.target.value })}
                />
                <Button type="submit" variant="outline"><T id="event-preparation.event-pull-list-section.save-group-name">Save</T></Button>
                <Button type="button" variant="ghost" onClick={() => setRenaming(null)}><T id="event-preparation.event-pull-list-section.cancel-group-name">Cancel</T></Button>
              </form>
            ) : (
              <h3>{group.label}{group.hidden && <small className="muted"> <T id="event-preparation.event-pull-list-section.hidden">(hidden)</T></small>}</h3>
            )}
            {manage && (
              <span className="pull-group-tools">
                <Button variant="ghost" aria-label={`Move ${group.label} up`} disabled={orderKeys.indexOf(group.group) === 0}
                  onClick={() => moveGroupTo(group.group, orderKeys.indexOf(group.group) - 1)}>
                  <ArrowUp size={14} />
                </Button>
                <Button variant="ghost" aria-label={`Move ${group.label} down`} disabled={orderKeys.indexOf(group.group) === orderKeys.length - 1}
                  onClick={() => moveGroupTo(group.group, orderKeys.indexOf(group.group) + 1)}>
                  <ArrowDown size={14} />
                </Button>
                <Button variant="ghost" aria-label={group.hidden ? `Show ${group.label}` : `Hide ${group.label}`}
                  onClick={() => setHidden(group.group, !group.hidden)}>
                  {group.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                </Button>
                {group.custom && (
                  <>
                    <Button variant="ghost" aria-label={`Rename ${group.label}`} onClick={() => setRenaming({ key: group.group, name: group.label })}>
                      <Pencil size={14} />
                    </Button>
                    <Button variant="destructive-ghost" aria-label={`Delete ${group.label}`}
                      onClick={() => saveLayout({
                        order: orderKeys.filter((key) => key !== group.group),
                        hidden: data.layout.hidden.filter((key) => key !== group.group),
                        custom: data.layout.custom.filter((custom) => custom.id !== group.group),
                      })}>
                      <Trash2 size={14} />
                    </Button>
                  </>
                )}
              </span>
            )}
          </div>
          {group.lines.length === 0 ? (
            <p className="muted"><T id="event-preparation.event-pull-list-section.nothing-to-pull">Nothing to pull.</T></p>
          ) : (
            <ul className="pull-lines">
              {group.lines.map((line) => (
                <PullLineRow
                  key={line.id}
                  eventId={event.id}
                  line={line}
                  list={data}
                  sections={sections.data ?? []}
                  change={change}
                />
              ))}
            </ul>
          )}
        </div>
      ))}
      {hiddenCount > 0 && (
        <Button variant="ghost" className="pull-show-hidden" onClick={() => setShowHidden(!showHidden)}>
          {showHidden
            ? <T id="event-preparation.event-pull-list-section.collapse-hidden">Collapse hidden groups</T>
            : <T id="event-preparation.event-pull-list-section.show-hidden" values={{ hiddenCount }}>{"Show hidden ({hiddenCount})"}</T>}
        </Button>
      )}
      {manage && (
        <form
          className="pull-add pull-add-group"
          onSubmit={(e) => {
            e.preventDefault();
            const name = newGroup.trim();
            if (!name) return;
            const id = crypto.randomUUID();
            setNewGroup("");
            saveLayout({ order: [...orderKeys, id], custom: [...data.layout.custom, { id, name }] });
          }}
        >
          <input
            aria-label="New group name"
            placeholder={groupNamePlaceholder} data-copy-id="event-preparation.event-pull-list-section.group-name.placeholder"
            maxLength={60}
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value)}
          />
          <Button type="submit" variant="outline">
            <Plus size={14} />
            <T id="event-preparation.event-pull-list-section.add-group">Add group</T>
          </Button>
        </form>
      )}
      {data.can.add && (
        <PullAddRow
          groups={data.groups.map((group) => ({ group: group.group, label: group.label }))}
          inventory={inventory}
          onAdd={addLine}
        />
      )}
      {lines.length > 0 && (
        <small className="muted">
          {lines.filter((line) => line.status !== "to_pull").length}<T id="event-preparation.event-pull-list-section.of-lines-pulled-or-further" values={{ linesCount: lines.length }}>{" of {linesCount} lines pulled or further along."}</T>
        </small>
      )}
    </Section>
  );
}

// --- Kitchen menu ---------------------------------------------------------------

export function EventKitchenMenuSection({ event }: { event: FlowEvent }) {
  const tbdPlaceholder = useCopy("event-preparation.event-kitchen-menu-section.tbd.placeholder", "TBD");
  const coursePlaceholder = useCopy("event-preparation.event-kitchen-menu-section.course.placeholder", "Course");
  const qtyPlaceholder = useCopy("event-preparation.event-kitchen-menu-section.qty.placeholder", "Qty");
  const prepTaskPlaceholder = useCopy("event-preparation.event-kitchen-menu-section.prep-task.placeholder", "Prep task");
  const menu = useResource(["event-kitchen-menu", event.id], () => preparationApi.kitchenMenu(event.id));
  const dishes = useResource(["recipes", "active"], () => recipesApi.list());
  const staff = useResource(["staff"], () => staffApi.list());
  const { error, run } = useAction();
  const [draft, setDraft] = useState({ recipeId: "", course: "", quantity: "" });
  const [task, setTask] = useState({ title: "", assigneeId: "" });
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add("printing-kitchen-sheet");
    const clear = () => { document.body.classList.remove("printing-kitchen-sheet"); setPrinting(false); };
    window.addEventListener("afterprint", clear, { once: true });
    const frame = requestAnimationFrame(() => window.print());
    return () => { cancelAnimationFrame(frame); window.removeEventListener("afterprint", clear); document.body.classList.remove("printing-kitchen-sheet"); };
  }, [printing]);
  if (menu.error)
    return (
      <Section title={<T id="event-preparation.event-kitchen-menu-section.kitchen-menu">Kitchen menu</T>}>
        <ErrorText message={menu.error} />
      </Section>
    );
  if (!menu.data) return <LoadingSkeleton />;
  const data: KitchenMenu = menu.data;
  const change = (action: () => Promise<KitchenMenu>) => run(async () => menu.replace(await action()));
  return (
    <Section
      title={<T id="event-preparation.event-kitchen-menu-section.kitchen-menu">Kitchen menu</T>}
      action={
        <span className="page-actions">
          <Button variant="outline" onClick={() => setPrinting(true)}>
            <Printer size={14} />
            <T id="event-preparation.event-kitchen-menu-section.print">Print</T>
          </Button>
          {data.canEdit && (
            <RegenerateButton
              label={<T id="event-preparation.event-kitchen-menu-section.regenerate-kitchen-menu">Regenerate kitchen menu</T>}
              preview={(discard) => preparationApi.previewKitchen(event.id, discard)}
              apply={(discard) => change(() => preparationApi.regenerateKitchen(event.id, discard))}
            />
          )}
        </span>
      }
    >
      <ErrorText message={error} />
      <article className="kitchen-print-sheet" aria-label="Kitchen sheet">
        <h2><T id="event-preparation.event-kitchen-menu-section.kitchen-sheet" values={{ title: event.title }}>{"{title} — kitchen sheet"}</T></h2>
        <p>{date(event.date)} · {data.servings === null ? <T id="event-preparation.event-kitchen-menu-section.servings-tbd">Servings TBD</T> : <T id="event-preparation.event-kitchen-menu-section.servings" values={{ servings: data.servings }}>{"{servings} servings"}</T>}</p>
        <p><T id="event-preparation.event-kitchen-menu-section.food-leaves-kitchen">{"Food leaves kitchen: "}</T>{data.leavesKitchenTime ? time(data.leavesKitchenTime) : <T id="event-preparation.event-kitchen-menu-section.tbd">TBD</T>}</p>
        <p><T id="event-preparation.event-kitchen-menu-section.venue-arrival">{"Venue arrival: "}</T>{data.venueArrivalAt ? time(utcToBusinessTime(new Date(data.venueArrivalAt)).time) : <T id="event-preparation.event-kitchen-menu-section.tbd">TBD</T>}</p>
        {data.courses.map((course) => <section key={course.course}>
          <h3>{course.course}</h3>
          <ul>{course.lines.map((line) => <li key={line.id}>
            <strong>{line.name}</strong> — {line.plannedQuantity ?? <T id="event-preparation.event-kitchen-menu-section.tbd">TBD</T>}
            {line.notes && ` · ${line.notes}`}
            {line.allergens.length > 0 && <T id="event-preparation.event-kitchen-menu-section.allergens" values={{ join: line.allergens.join(", ") }}>{" · Allergens: {join}"}</T>}
          </li>)}</ul>
        </section>)}
        <h3><T id="event-preparation.event-kitchen-menu-section.prep-assignments">Prep assignments</T></h3>
        <ul>{data.tasks.map((task) => <li key={task.id}>{task.title} — {task.assignees.map((person) => person.name).join(", ") || <T id="event-preparation.event-kitchen-menu-section.unassigned">Unassigned</T>}</li>)}</ul>
      </article>
      <p>
        {data.servings !== null ? <T id="event-preparation.event-kitchen-menu-section.servings" values={{ servings: data.servings }}>{"{servings} servings"}</T> : <T id="event-preparation.event-kitchen-menu-section.servings-not-set">Servings not set</T>}
        {data.venueArrivalAt && <T id="event-preparation.event-kitchen-menu-section.crew-arrives" values={{ time: time(utcToBusinessTime(new Date(data.venueArrivalAt)).time) }}>{" · Crew arrives {time}"}</T>}
      </p>
      {data.canEdit ? (
        <FormField label={<T id="event-preparation.event-kitchen-menu-section.food-leaves-the-kitchen">Food leaves the kitchen</T>}>
          <TimeInput
            value={data.leavesKitchenTime ?? ""}
            onChange={(e) =>
              void change(() => preparationApi.setLeavesKitchen(event.id, e.target.value || null))
            }
          />
        </FormField>
      ) : (
        data.leavesKitchenTime && <p><T id="event-preparation.event-kitchen-menu-section.food-leaves-the-kitchen-at" values={{ leavesKitchenTime: time(data.leavesKitchenTime) }}>{"Food leaves the kitchen at {leavesKitchenTime}."}</T></p>
      )}
      {!data.exists && <p className="muted"><T id="event-preparation.event-kitchen-menu-section.no-kitchen-menu-yet-start">No kitchen menu yet. Start planning or add a dish.</T></p>}
      {data.courses.flatMap((course) => course.lines).some((line) => !line.scalable) && (
        <div role="status" className="planning-conflict warning">
          <strong><T id="event-preparation.event-kitchen-menu-section.dishes-without-a-yield-excluded">Dishes without a yield — excluded from ingredient requirements:</T></strong>{" "}
          {data.courses.flatMap((course) => course.lines).filter((line) => !line.scalable)
            .map((line) => line.name).join(", ")}
        </div>
      )}
      {data.courses.map((course) => (
        <div key={course.course} className="kitchen-course">
          <h3>{course.course}</h3>
          <ul className="kitchen-lines">
            {course.lines.map((line) => (
              <li key={line.id} data-tbd={line.tbd || undefined}>
                <span className="pull-name">
                  <strong><Link to={`/recipes/${line.recipeId}`}>{line.name}</Link></strong>
                  {line.plannedQuantity !== null && line.scalable && (
                    <small><Link to={`/recipes/${line.recipeId}?servings=${line.plannedQuantity}#scale`}><T id="event-preparation.event-kitchen-menu-section.method-and-ingredients-for-servings" values={{ plannedQuantity: line.plannedQuantity }}>{"Method and ingredients for {plannedQuantity} servings"}</T></Link></small>
                  )}
                  <small>
                    {[
                      line.dietaryTags.join(", "),
                      line.allergens.length ? `Allergens: ${line.allergens.join(", ")}` : null,
                      line.notes,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                {data.canEdit ? (
                  <input
                    className="pull-quantity"
                    aria-label={`Planned quantity of ${line.name}`}
                    inputMode="decimal"
                    placeholder={tbdPlaceholder} data-copy-id="event-preparation.event-kitchen-menu-section.tbd.placeholder"
                    defaultValue={line.plannedQuantity ?? ""}
                    onBlur={(e) => {
                      const text = e.target.value.trim();
                      const next = text === "" ? null : Number(text);
                      if (next !== null && !Number.isFinite(next)) return;
                      if (next !== line.plannedQuantity)
                        void change(() =>
                          preparationApi.updateKitchenLine(event.id, line.id, { plannedQuantity: next }),
                        );
                    }}
                  />
                ) : (
                  <span className="pull-quantity">{line.plannedQuantity ?? <T id="event-preparation.event-kitchen-menu-section.tbd">TBD</T>}</span>
                )}
                {data.canEdit && (
                  <Button
                    variant="destructive-ghost"
                    aria-label={`Remove ${line.name}`}
                    onClick={() => void change(() => preparationApi.removeKitchenLine(event.id, line.id))}
                  >
                    <Trash2 size={14} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {data.canEdit && (
        <form
          className="pull-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.recipeId) return;
            const quantity = draft.quantity.trim() === "" ? null : Number(draft.quantity);
            void change(async () => {
              const next = await preparationApi.addKitchenLine(event.id, {
                recipeId: draft.recipeId,
                course: draft.course,
                plannedQuantity: quantity !== null && Number.isFinite(quantity) ? quantity : data.servings,
              });
              setDraft({ recipeId: "", course: draft.course, quantity: "" });
              return next;
            });
          }}
        >
          <Dropdown
            aria-label="New dish"
            value={draft.recipeId}
            onChange={(e) => setDraft({ ...draft, recipeId: e.target.value })}
          >
            <option value="">Choose a dish</option>
            {(dishes.data ?? []).map((dish) => (
              <option key={dish.id} value={dish.id}>
                {dish.name}
              </option>
            ))}
          </Dropdown>
          <input
            aria-label="New dish course"
            placeholder={coursePlaceholder} data-copy-id="event-preparation.event-kitchen-menu-section.course.placeholder"
            maxLength={100}
            value={draft.course}
            onChange={(e) => setDraft({ ...draft, course: e.target.value })}
          />
          <input
            aria-label="New dish quantity"
            placeholder={qtyPlaceholder} data-copy-id="event-preparation.event-kitchen-menu-section.qty.placeholder"
            inputMode="decimal"
            value={draft.quantity}
            onChange={(e) => setDraft({ ...draft, quantity: e.target.value })}
          />
          <Button type="submit" variant="outline">
            <Plus size={14} />
            <T id="event-preparation.event-kitchen-menu-section.add-dish">Add dish</T>
          </Button>
        </form>
      )}
      <div className="kitchen-tasks">
        <h3><T id="event-preparation.event-kitchen-menu-section.kitchen-tasks">Kitchen tasks</T></h3>
        {data.tasks.length === 0 ? (
          <p className="muted"><T id="event-preparation.event-kitchen-menu-section.no-kitchen-tasks-yet">No kitchen tasks yet.</T></p>
        ) : (
          <ul>
            {data.tasks.map((t) => (
              <li key={t.id}>
                {t.title} <small>{t.assignees.map((a) => a.name).join(", ") || <T id="event-preparation.event-kitchen-menu-section.unassigned">Unassigned</T>}</small>
              </li>
            ))}
          </ul>
        )}
        {data.canAssign && (
          <form
            className="pull-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (!task.title.trim()) return;
              void run(async () => {
                await tasksApi.create({
                  title: task.title.trim(),
                  type: "kitchen",
                  eventId: event.id,
                  assigneeIds: task.assigneeId ? [task.assigneeId] : [],
                });
                setTask({ title: "", assigneeId: "" });
                menu.replace(await preparationApi.kitchenMenu(event.id));
              });
            }}
          >
            <input
              aria-label="Kitchen task title"
              placeholder={prepTaskPlaceholder} data-copy-id="event-preparation.event-kitchen-menu-section.prep-task.placeholder"
              maxLength={200}
              value={task.title}
              onChange={(e) => setTask({ ...task, title: e.target.value })}
            />
            <Dropdown
              aria-label="Kitchen task assignee"
              value={task.assigneeId}
              onChange={(e) => setTask({ ...task, assigneeId: e.target.value })}
            >
              <option value="">Unassigned</option>
              {(staff.data ?? [])
                .filter((member) => member.active)
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
            </Dropdown>
            <Button type="submit" variant="outline">
              <Plus size={14} />
              <T id="event-preparation.event-kitchen-menu-section.assign-prep">Assign prep</T>
            </Button>
          </form>
        )}
      </div>
    </Section>
  );
}

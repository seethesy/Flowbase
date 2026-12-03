import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { roles, type Role } from "../../../shared/access";
import { navHidden, navHiddenBy } from "../../../shared/nav-visibility";
import {
  emptyNavLayout,
  mergeNav,
  moved,
  navDocOf,
  navSlug,
  type MergedGroup,
  type MergedTab,
  type NavLayoutDoc,
} from "../../../shared/navigation-layout";
import { navLayoutSchema } from "../../../shared/navigation-layout-schema";
import { z } from "zod";
import { request } from "../../services/core";
import { roleLabel } from "../../services/users";
import { useLiveEdit } from "../copy";
import { navigationGroups, savedNavigationLayout, setNavLayout, type NavGroup, type NavTab } from "../navigation";
import { usePermissions } from "../permissions";

// Live-edit controls for the sidebar headings and the tabs under them
// (FLOW-405): add, rename (an Admin's own headings and tabs; built-in names
// are live wording), remove (built-ins hidden for everyone, custom ones
// deleted; both restorable from Removed) and reorder with the arrow buttons,
// which are keyboard buttons too. Changes are staged as one navigation
// document and saved by the live-edit Save; Cancel drops them. Edit chrome:
// its wording isn't wrapped in <T>.

// The arrangement as the editor sees it: the staged one, or the saved one.
function useArrangement() {
  const live = useLiveEdit();
  const { actor } = usePermissions();
  const groups = mergeNav(navigationGroups, live.navLayoutPending ?? savedNavigationLayout());
  const stage = (next: MergedGroup[]) => {
    const doc = navDocOf(next);
    const saved = savedNavigationLayout() ?? emptyNavLayout();
    live.stageNavLayout(JSON.stringify(navDocOf(mergeNav(navigationGroups, saved))) === JSON.stringify(doc) ? null : doc);
  };
  const removal = () => ({ at: new Date().toISOString(), by: actor?.userId ?? "Admin" });
  return { live, groups, stage, removal, canEdit: live.editing && live.canEditLayout && !live.previewRole };
}

// Who a heading or tab is hidden from (FLOW-406), Admin included, with the
// live-edit "Who sees this" changes staged.
export function hiddenFromRoles(hiddenSetting: ReturnType<typeof navHidden>, groupId: string, tabId?: string): Role[] {
  return roles.filter((role) => navHiddenBy(hiddenSetting, role, groupId, tabId));
}

// The "Hidden" badge in live edit (FLOW-406 AC1): dimmed with who it's hidden from.
export function HiddenBadge({ group, tab }: { group: NavGroup; tab?: NavTab }) {
  const live = useLiveEdit();
  if (!live.editing || live.previewRole) return null;
  const hidden = hiddenFromRoles(live.navPending ?? navHidden(), group.copyId, tab?.copyId);
  if (!hidden.length) return null;
  const who = hidden.map(roleLabel).join(", ");
  return (
    <span className="nav-hidden-badge" title={`Hidden from: ${who}`} aria-label={`Hidden from ${who}`}>
      Hidden
    </span>
  );
}

const NameForm = ({ label, initial, onDone }: { label: string; initial: string; onDone: (name: string | null) => void }) => {
  const [name, setName] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onDone(name.trim() || null);
  };
  return (
    <form className="nav-edit-name" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
      <input
        aria-label={label}
        value={name}
        maxLength={60}
        autoFocus
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onDone(null);
        }}
      />
      <button type="submit" aria-label={`Save ${label.toLowerCase()}`} disabled={!name.trim()}>
        <Check size={13} />
      </button>
    </form>
  );
};

const stop = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
  event.preventDefault();
  event.stopPropagation();
};

// A heading's controls in the sidebar: move up/down, rename (an Admin's own
// heading), remove.
export function NavHeadingControls({ group }: { group: NavGroup }) {
  const { groups, stage, removal, canEdit } = useArrangement();
  const [renaming, setRenaming] = useState(false);
  if (!canEdit) return null;
  const index = groups.findIndex((each) => each.id === group.copyId);
  if (index === -1) return null;
  const shown = groups.filter((each) => !each.removed);
  const position = shown.findIndex((each) => each.id === group.copyId);
  // Moves past removed headings, so each press moves one visible place.
  const move = (by: number) => {
    const target = shown[position + by];
    if (!target) return;
    stage(moved(groups, index, groups.indexOf(target) - index));
  };
  const update = (patch: Partial<MergedGroup>) => stage(groups.map((each, k) => (k === index ? { ...each, ...patch } : each)));
  return (
    <span className="nav-edit-controls" onClick={stop}>
      <button type="button" aria-label={`Move ${group.name} up`} title="Move up" disabled={position <= 0} onClick={(event) => { stop(event); move(-1); }}>
        <ArrowUp size={13} />
      </button>
      <button type="button" aria-label={`Move ${group.name} down`} title="Move down" disabled={position >= shown.length - 1} onClick={(event) => { stop(event); move(1); }}>
        <ArrowDown size={13} />
      </button>
      {group.custom && (renaming ? (
        <NameForm label={`Name of ${group.name}`} initial={group.name} onDone={(name) => { setRenaming(false); if (name) update({ name }); }} />
      ) : (
        <button type="button" aria-label={`Rename ${group.name}`} title="Rename" onClick={(event) => { stop(event); setRenaming(true); }}>
          <Pencil size={13} />
        </button>
      ))}
      <button
        type="button"
        className="layout-delete"
        aria-label={`Remove ${group.name}`}
        title={group.custom ? "Delete this heading (restorable from Removed)" : "Hide this heading for everyone (restorable from Removed)"}
        onClick={(event) => { stop(event); update({ removed: removal() }); }}
      >
        <Trash2 size={13} />
      </button>
    </span>
  );
}

// A tab's controls in the tab bar: move left/right, rename (an Admin's own
// tab), remove.
export function NavTabControls({ group, tab }: { group: NavGroup; tab: NavTab }) {
  const { groups, stage, removal, canEdit } = useArrangement();
  const [renaming, setRenaming] = useState(false);
  if (!canEdit) return null;
  const groupIndex = groups.findIndex((each) => each.id === group.copyId);
  const entry = groups[groupIndex];
  if (!entry) return null;
  const index = entry.tabs.findIndex((each) => each.id === tab.copyId);
  if (index === -1) return null;
  const shown = entry.tabs.filter((each) => !each.removed);
  const position = shown.findIndex((each) => each.id === tab.copyId);
  const setTabs = (tabs: MergedTab[]) => stage(groups.map((each, k) => (k === groupIndex ? { ...each, tabs } : each)));
  const move = (by: number) => {
    const target = shown[position + by];
    if (target) setTabs(moved(entry.tabs, index, entry.tabs.indexOf(target) - index));
  };
  const update = (patch: Partial<MergedTab>) => setTabs(entry.tabs.map((each, k) => (k === index ? { ...each, ...patch } : each)));
  const name = `${group.name} › ${tab.name}`;
  return (
    <span className="nav-edit-controls" onClick={stop}>
      <button type="button" aria-label={`Move ${name} left`} title="Move left" disabled={position <= 0} onClick={(event) => { stop(event); move(-1); }}>
        <ArrowLeft size={13} />
      </button>
      <button type="button" aria-label={`Move ${name} right`} title="Move right" disabled={position >= shown.length - 1} onClick={(event) => { stop(event); move(1); }}>
        <ArrowRight size={13} />
      </button>
      {tab.custom && (renaming ? (
        <NameForm label={`Name of ${name}`} initial={tab.name} onDone={(next) => { setRenaming(false); if (next) update({ name: next }); }} />
      ) : (
        <button type="button" aria-label={`Rename ${name}`} title="Rename" onClick={(event) => { stop(event); setRenaming(true); }}>
          <Pencil size={13} />
        </button>
      ))}
      <button
        type="button"
        className="layout-delete"
        aria-label={`Remove ${name}`}
        title={tab.custom ? "Delete this tab (restorable from Removed)" : "Hide this tab for everyone (restorable from Removed)"}
        disabled={shown.length <= 1 && Boolean(group.custom)}
        onClick={(event) => { stop(event); update({ removed: removal() }); }}
      >
        <Trash2 size={13} />
      </button>
    </span>
  );
}

// "Add tab" at the end of a heading's tab bar: a blank grid page.
export function NavAddTab({ group }: { group: NavGroup }) {
  const { groups, stage, canEdit } = useArrangement();
  const [adding, setAdding] = useState(false);
  if (!canEdit) return null;
  const groupIndex = groups.findIndex((each) => each.id === group.copyId);
  if (groupIndex === -1) return null;
  if (adding)
    return (
      <NameForm
        label={`New tab under ${group.name}`}
        initial=""
        onDone={(name) => {
          setAdding(false);
          if (!name) return;
          const entry = groups[groupIndex];
          const id = navSlug(name, entry.tabs.map((tab) => tab.id));
          stage(groups.map((each, k) => (k === groupIndex ? { ...each, tabs: [...each.tabs, { id, name, custom: true, removed: null }] } : each)));
        }}
      />
    );
  return (
    <button type="button" className="nav-add" aria-label={`Add tab under ${group.name}`} onClick={() => setAdding(true)}>
      <Plus size={13} /> Add tab
    </button>
  );
}

// "Add heading" at the end of the sidebar: a heading with one blank tab.
export function NavAddHeading() {
  const { groups, stage, canEdit } = useArrangement();
  const [adding, setAdding] = useState(false);
  if (!canEdit) return null;
  if (adding)
    return (
      <NameForm
        label="New heading"
        initial=""
        onDone={(name) => {
          setAdding(false);
          if (!name) return;
          const id = navSlug(name, [...groups.map((group) => group.id), ...navigationGroups.map((group) => group.copyId)]);
          stage([...groups, { id, name, custom: true, removed: null, tabs: [{ id: "overview", name: "Overview", custom: true, removed: null }] }]);
        }}
      />
    );
  return (
    <button type="button" className="nav-add" onClick={() => setAdding(true)}>
      <Plus size={14} /> Add heading
    </button>
  );
}

// Removed headings and tabs, each with Restore (FLOW-405 AC3).
export function NavRemovedTray() {
  const { groups, stage, canEdit } = useArrangement();
  const [open, setOpen] = useState(false);
  if (!canEdit) return null;
  const nameOf = (group: MergedGroup, tab?: MergedTab) => {
    const code = navigationGroups.find((each) => each.copyId === group.id);
    const groupName = group.name ?? code?.name ?? group.id;
    if (!tab) return groupName;
    return `${groupName} › ${tab.name ?? code?.tabs.find((each) => each.copyId === tab.id)?.name ?? tab.id}`;
  };
  const items = groups.flatMap((group, groupIndex) => [
    ...(group.removed ? [{ name: nameOf(group), restore: () => stage(groups.map((each, k) => (k === groupIndex ? { ...each, removed: null } : each))) }] : []),
    ...group.tabs.flatMap((tab, tabIndex) =>
      tab.removed
        ? [{
            name: nameOf(group, tab),
            restore: () =>
              stage(groups.map((each, k) => (k === groupIndex ? { ...each, tabs: each.tabs.map((t, j) => (j === tabIndex ? { ...t, removed: null } : t)) } : each))),
          }]
        : [],
    ),
  ]);
  return (
    <span className="nav-removed">
      <button type="button" className="nav-add" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Undo2 size={13} /> {`Removed (${items.length})`}
      </button>
      {open && (
        <div className="nav-removed-list" role="dialog" aria-label="Removed headings and tabs">
          {items.length === 0 ? (
            <p className="muted">Nothing is removed.</p>
          ) : (
            <ul>
              {items.map((item) => (
                <li key={item.name}>
                  <span>{item.name}</span>
                  <button type="button" onClick={item.restore} aria-label={`Restore ${item.name}`}>
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </span>
  );
}

// Saves the arrangement with the live-edit Save (FLOW-405).
export async function saveNavLayout(doc: NavLayoutDoc) {
  const { layout } = await request(z.object({ layout: navLayoutSchema.nullable() }), "/api/permissions/navigation-layout", "PUT", doc);
  setNavLayout(layout);
}

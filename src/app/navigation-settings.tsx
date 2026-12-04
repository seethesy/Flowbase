import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Plus, Search, Users } from "lucide-react";
import { activeRoleKeys } from "../../shared/access";
import { normalizeNavHidden, type NavHidden } from "../../shared/nav-visibility";
import { navHidden } from "../../shared/nav-visibility";
import type { NavIconName } from "../../shared/nav-icon-names";
import { emptyNavLayout, mergeNav, moved, navDocOf, navSlug, type MergedGroup, type MergedTab } from "../../shared/navigation-layout";
import { Button } from "../components/ui/button";
import { Dropdown } from "../components/ui/Dropdown";
import { RoundCheck } from "../components/ui/round-check";
import { roleLabel } from "../services/users";
import { COPY_QUERY_KEY, copyApi, useLiveEdit } from "./copy";
import { saveNavLayout } from "./live-edit/nav-editor";
import { headingBlocked, keyOf, saveNavHidden, tabBlocked, withCell } from "./live-edit/nav-visibility-editor";
import { defaultGroupIcon, navIconList, navIcons } from "./nav-icons";
import { navigationGroups, navKey, savedNavigationLayout, secondaryPages, useNavigationVersion, type NavGroup, type NavTab } from "./navigation";
import { usePermissions } from "./permissions";

// FLOW-539: Settings › Navigation, where an Admin arranges the sidebar (it
// replaces the editor's Menu panel, FLOW-466, now the sidebar is hidden while
// editing, FLOW-538). A tree of headings and their tabs: drag (or the arrow
// buttons and "Heading") to reorder tabs and move them under another heading,
// drag headings into order; rename (blank = the default name), hide or show,
// choose who sees each (the roles of the Visibility tab, FLOW-284/405) and its
// icon (nav-icons.ts). A preview of the sidebar sits beside it. Save writes
// the same documents the Menu panel did (FLOW-466): the arrangement, the
// built-in names' wording and who sees what. Settings and the Dashboard can't
// be hidden from Admin. Admin configuration chrome: its wording isn't wrapped
// in <T> (like roles-permissions.tsx).

const NAV_MIME = "application/x-flowbase-nav";
type Dragged = { group: string; tab?: string };
// The heading and its tabs that must stay in sight of Admin.
const REQUIRED_GROUP = "dashboard";

type Draft = {
  groups: MergedGroup[];
  // Built-in names by wording key (nav.<copyId>); "" goes back to the default.
  names: Record<string, string>;
  hidden: NavHidden;
};
const savedDraft = (): Draft => ({
  groups: mergeNav(navigationGroups, savedNavigationLayout()),
  names: {},
  hidden: normalizeNavHidden(navHidden()),
});
const tabKey = (tab: MergedTab) => `${tab.custom ? "c" : "b"}:${tab.from ?? ""}:${tab.id}`;
const codeGroup = (id: string) => navigationGroups.find((group) => group.copyId === id);
// A built-in tab's code entry, wherever it sits now.
const codeTab = (groupId: string, tab: MergedTab) => (tab.custom ? undefined : codeGroup(tab.from ?? groupId)?.tabs.find((each) => each.copyId === tab.id));

export function NavigationSettings() {
  useNavigationVersion();
  const live = useLiveEdit();
  const { actor, can } = usePermissions();
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft>(savedDraft);
  const [base, setBase] = useState<Draft>(savedDraft);
  const [open, setOpen] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  // The saved arrangement can load (or change elsewhere) after this opens.
  const latest = JSON.stringify(savedDraft());
  useEffect(() => {
    if (dirty) return;
    const fresh = JSON.parse(latest) as Draft;
    setDraft(fresh);
    setBase(fresh);
    // Only when what is saved changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest]);
  if (!live.canEditLayout) return <p className="muted">Only an Admin who can edit pages arranges the navigation.</p>;
  const groups = draft.groups;
  const canChooseRoles = can("users.manage");

  // ---- names --------------------------------------------------------------------
  const savedName = (copyId: string, fallback: string) => live.overrides[navKey(copyId)] ?? fallback;
  const groupName = (group: MergedGroup) => {
    if (group.custom) return group.name ?? group.id;
    const key = navKey(group.id);
    const fallback = codeGroup(group.id)?.name ?? group.id;
    return key in draft.names ? draft.names[key] || fallback : savedName(group.id, fallback);
  };
  const tabName = (group: MergedGroup, tab: MergedTab) => {
    if (tab.custom) return tab.name ?? tab.id;
    const key = navKey(tab.id);
    const fallback = codeTab(group.id, tab)?.name ?? tab.id;
    return key in draft.names ? draft.names[key] || fallback : savedName(tab.id, fallback);
  };
  const update = (change: (current: Draft) => Draft) => {
    setDraft(change);
    setError("");
  };
  const setGroups = (next: MergedGroup[]) => update((current) => ({ ...current, groups: next }));
  const setGroup = (id: string, change: (group: MergedGroup) => MergedGroup) => setGroups(groups.map((group) => (group.id === id ? change(group) : group)));
  const setTab = (groupId: string, key: string, change: (tab: MergedTab) => MergedTab) =>
    setGroup(groupId, (group) => ({ ...group, tabs: group.tabs.map((tab) => (tabKey(tab) === key ? change(tab) : tab)) }));
  const rename = (group: MergedGroup, tab: MergedTab | undefined, name: string) => {
    const custom = tab ? tab.custom : group.custom;
    if (custom) {
      // A new heading's or tab's name is plain text and can't be blank.
      if (!name.trim()) return;
      if (tab) setTab(group.id, tabKey(tab), (each) => ({ ...each, name: name.trim() }));
      else setGroup(group.id, (each) => ({ ...each, name: name.trim() }));
      return;
    }
    const key = navKey(tab ? tab.id : group.id);
    update((current) => ({ ...current, names: { ...current.names, [key]: name } }));
  };

  // ---- moving ---------------------------------------------------------------------
  const shownGroups = groups;
  const moveGroup = (id: string, by: number) => {
    const index = groups.findIndex((group) => group.id === id);
    setGroups(moved(groups, index, by));
  };
  // A tab moves under `toGroup`, before the tab with key `before` (else last).
  const moveTab = (fromGroup: string, key: string, toGroup: string, before?: string) => {
    const source = groups.find((group) => group.id === fromGroup)!;
    const tab = source.tabs.find((each) => tabKey(each) === key)!;
    const label = `${groupName(source)} › ${tabName(source, tab)}`;
    if (fromGroup !== toGroup) {
      if (tab.custom) {
        setMessage(`${label} is a page of its own heading: it can't move under another one.`);
        return;
      }
    }
    const home = tab.from ?? fromGroup;
    const placed: MergedTab = { ...tab, from: home === toGroup ? undefined : home };
    if (!placed.from) delete placed.from;
    const next = groups.map((group) => {
      let tabs = group.tabs;
      if (group.id === fromGroup) tabs = tabs.filter((each) => tabKey(each) !== key);
      if (group.id === toGroup) {
        const at = before ? tabs.findIndex((each) => tabKey(each) === before) : -1;
        tabs = at < 0 ? [...tabs, placed] : [...tabs.slice(0, at), placed, ...tabs.slice(at)];
      }
      return tabs === group.tabs ? group : { ...group, tabs };
    });
    setGroups(next);
    if (fromGroup !== toGroup) setMessage(`${label} is now under ${groupName(groups.find((group) => group.id === toGroup)!)}.`);
  };
  const stepTab = (groupId: string, key: string, by: number) => {
    const group = groups.find((each) => each.id === groupId)!;
    const index = group.tabs.findIndex((tab) => tabKey(tab) === key);
    setGroup(groupId, (each) => ({ ...each, tabs: moved(each.tabs, index, by) }));
  };
  const drop = (from: Dragged, to: Dragged) => {
    if (!from.tab) {
      if (to.tab || from.group === to.group) return;
      const index = groups.findIndex((group) => group.id === from.group);
      const target = groups.findIndex((group) => group.id === to.group);
      const next = [...groups];
      const [item] = next.splice(index, 1);
      next.splice(target > index ? target - 1 : target, 0, item);
      setGroups(next);
      return;
    }
    moveTab(from.group, from.tab, to.group, to.tab);
  };
  const dragProps = (item: Dragged) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.stopPropagation();
      event.dataTransfer.setData(NAV_MIME, JSON.stringify(item));
      event.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(NAV_MIME)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      try {
        drop(JSON.parse(event.dataTransfer.getData(NAV_MIME)) as Dragged, item);
      } catch {
        // Not a navigation item.
      }
    },
  });

  // ---- hiding, icons, who sees ------------------------------------------------------
  const removal = () => ({ at: new Date().toISOString(), by: actor?.userId ?? "Admin" });
  const required = (group: MergedGroup) => group.id === REQUIRED_GROUP;
  const navGroupOf = (group: MergedGroup): NavGroup => ({
    copyId: group.id,
    name: groupName(group),
    tabs: group.tabs.map((tab) => codeTab(group.id, tab) ? { ...codeTab(group.id, tab)!, ...(tab.from ? { home: tab.from } : {}) } : { copyId: tab.id, name: tabName(group, tab), to: "" }),
    ...(group.custom ? { custom: true } : {}),
  });
  const setIcon = (group: MergedGroup, tab: MergedTab | undefined, icon: NavIconName | undefined) => {
    const apply = <E extends MergedTab>(each: E): E => {
      const next = { ...each, icon };
      if (!icon) delete next.icon;
      return next;
    };
    if (tab) setTab(group.id, tabKey(tab), apply);
    else setGroup(group.id, apply);
    setPicker(null);
  };

  // ---- saving -------------------------------------------------------------------------
  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const doc = navDocOf(draft.groups);
      const savedDoc = navDocOf(mergeNav(navigationGroups, savedNavigationLayout() ?? emptyNavLayout()));
      // The arrangement first, so new headings and tabs exist before who sees them.
      if (JSON.stringify(doc) !== JSON.stringify(savedDoc)) await saveNavLayout(doc);
      const names = Object.entries(draft.names);
      const edits = names.flatMap(([key, text]) => (text.trim() ? [{ key, text: text.trim(), placeholders: [] }] : []));
      if (edits.length) client.setQueryData(COPY_QUERY_KEY, await copyApi.save(edits));
      for (const [key, text] of names) if (!text.trim() && live.overrides[key] !== undefined) await copyApi.reset(key);
      if (names.length) await client.invalidateQueries({ queryKey: COPY_QUERY_KEY });
      if (JSON.stringify(draft.hidden) !== JSON.stringify(base.hidden)) await saveNavHidden(draft.hidden);
      const fresh = { ...savedDraft(), names: {} };
      setDraft(fresh);
      setBase(fresh);
      setMessage("Navigation saved.");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // ---- one heading or tab ---------------------------------------------------------------
  const row = (group: MergedGroup, tab: MergedTab | undefined, index: number, count: number) => {
    const name = tab ? tabName(group, tab) : groupName(group);
    const label = tab ? `${groupName(group)} › ${name}` : name;
    const id = tab ? `${group.id}|${tabKey(tab)}` : group.id;
    const removed = Boolean(tab ? tab.removed : group.removed);
    const locked = required(group) && (!tab || index === 0);
    const icon = (tab ? tab.icon : group.icon) as NavIconName | undefined;
    const Icon = icon ? navIcons[icon].icon : tab ? null : navIcons[defaultGroupIcon(group.id)].icon;
    const nav = navGroupOf(group);
    const navTab: NavTab | undefined = tab ? nav.tabs[group.tabs.indexOf(tab)] : undefined;
    const lastVisibleTab = Boolean(tab && !tab.removed && group.tabs.filter((each) => !each.removed).length <= 1 && group.custom);
    return (
      <div className={`nav-settings-row${removed ? " is-hidden" : ""}`}>
        <GripVertical size={14} aria-hidden="true" className="nav-settings-grip" />
        <button
          type="button"
          className="nav-settings-icon"
          aria-label={`Icon for ${label}`}
          title="Choose an icon"
          aria-expanded={picker === id}
          onClick={() => setPicker(picker === id ? null : id)}
        >
          {Icon ? <Icon size={16} aria-hidden="true" /> : <span className="muted" aria-hidden="true">—</span>}
        </button>
        <NameInput
          label={`Name of ${label}`}
          value={name}
          placeholder={tab ? (codeTab(group.id, tab)?.name ?? "") : (codeGroup(group.id)?.name ?? "")}
          onChange={(next) => rename(group, tab, next)}
        />
        {tab && (
          <Dropdown
            aria-label={`Heading for ${label}`}
            value={group.id}
            disabled={tab.custom}
            title={tab.custom ? "A new tab stays under its own heading." : undefined}
            onChange={(event) => moveTab(group.id, tabKey(tab), event.target.value)}
          >
            {groups.map((each) => (
              <option key={each.id} value={each.id}>
                {groupName(each)}
              </option>
            ))}
          </Dropdown>
        )}
        <button type="button" className="nav-settings-step" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => (tab ? stepTab(group.id, tabKey(tab), -1) : moveGroup(group.id, -1))}>
          <ArrowUp size={13} aria-hidden="true" />
        </button>
        <button type="button" className="nav-settings-step" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => (tab ? stepTab(group.id, tabKey(tab), 1) : moveGroup(group.id, 1))}>
          <ArrowDown size={13} aria-hidden="true" />
        </button>
        {canChooseRoles && (
          <Button variant="ghost" aria-label={`Visible to: ${label}`} aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
            <Users size={14} aria-hidden="true" /> Visible to
          </Button>
        )}
        <Button
          variant="ghost"
          aria-label={`${removed ? "Show" : "Hide"} ${label}`}
          disabled={(locked && !removed) || (lastVisibleTab && !removed)}
          title={locked ? "Always shown to Admin." : lastVisibleTab ? "A heading keeps at least one tab." : removed ? "Show it again" : "Hide it for everyone"}
          onClick={() => {
            const flag = removed ? null : removal();
            if (tab) setTab(group.id, tabKey(tab), (each) => ({ ...each, removed: flag }));
            else setGroup(group.id, (each) => ({ ...each, removed: flag }));
          }}
        >
          {removed ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />} {removed ? "Show" : "Hide"}
        </Button>
        {picker === id && (
          <IconPicker
            label={label}
            current={icon}
            onPick={(next) => setIcon(group, tab, next)}
            onClose={() => setPicker(null)}
          />
        )}
        {open === id && canChooseRoles && (
          <fieldset className="nav-settings-who" aria-label={`Visible to ${label}`}>
            <legend>Visible to</legend>
            <p className="muted">Hides it from the sidebar, tabs, breadcrumb and the editor's Page menu. The role's permissions still apply.</p>
            <ul>
              {activeRoleKeys().map((role) => {
                const key = keyOf(nav, navTab);
                const list = draft.hidden[role] ?? [];
                const headingOff = Boolean(tab) && list.includes(group.id);
                const adminLocked = role === "admin" && required(group);
                const blocked = adminLocked
                  ? "Always shown to Admin"
                  : headingOff
                    ? `${groupName(group)} is hidden`
                    : navTab
                      ? tabBlocked(nav, navTab, role)
                      : headingBlocked(nav, role);
                const shown = adminLocked || (!headingOff && !list.includes(key));
                return (
                  <li key={role}>
                    <label title={blocked ?? undefined}>
                      <RoundCheck
                        checked={shown && (!blocked || adminLocked)}
                        disabled={Boolean(blocked)}
                        onChange={(event) => update((current) => ({ ...current, hidden: withCell(current.hidden, role, key, event.target.checked) }))}
                      />
                      {roleLabel(role)}
                      {role === "admin" && !adminLocked ? <small> normal view only</small> : blocked ? <small> {blocked}</small> : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
      </div>
    );
  };

  return (
    <div className="nav-settings">
      <div className="nav-settings-main">
        <p className="muted">
          Drag headings and tabs into order, or use the arrows. Choose a tab's heading to move it under another one. A blank name goes back to the default.
          Settings and the Dashboard are always shown to Admin.
        </p>
        <ol className="nav-settings-tree" aria-label="Sidebar headings">
          {shownGroups.map((group, index) => {
            const name = groupName(group);
            return (
              <li key={group.id} className="nav-settings-heading" aria-label={name} {...dragProps({ group: group.id })}>
                {row(group, undefined, index, shownGroups.length)}
                <ol className="nav-settings-tabs" aria-label={`Tabs under ${name}`}>
                  {group.tabs.map((tab, tabIndex) => (
                    <li key={tabKey(tab)} {...dragProps({ group: group.id, tab: tabKey(tab) })}>
                      {row(group, tab, tabIndex, group.tabs.length)}
                    </li>
                  ))}
                </ol>
                {adding === group.id ? (
                  <NewName
                    label={`New tab under ${name}`}
                    onAdd={(tabName) => {
                      setAdding(null);
                      const id = navSlug(tabName, group.tabs.map((tab) => tab.id));
                      setGroup(group.id, (each) => ({ ...each, tabs: [...each.tabs, { id, name: tabName, custom: true, removed: null }] }));
                      setMessage(`${tabName} is added under ${name}: a blank page.`);
                    }}
                    onCancel={() => setAdding(null)}
                  />
                ) : (
                  <button type="button" className="nav-settings-add" aria-label={`Add tab under ${name}`} onClick={() => setAdding(group.id)}>
                    <Plus size={13} aria-hidden="true" /> Tab
                  </button>
                )}
              </li>
            );
          })}
          {secondaryPages.map((page) => (
            <li key={page.to} className="nav-settings-heading nav-settings-fixed" aria-label={page.name}>
              <div className="nav-settings-row">
                <span className="nav-settings-fixed-name">{savedName(page.copyId, page.name)}</span>
                <small className="muted">{page.to === "/settings" ? "Always shown to Admin" : "At the bottom of the sidebar"}</small>
              </div>
            </li>
          ))}
        </ol>
        {adding === "" ? (
          <NewName
            label="New heading"
            onAdd={(name) => {
              setAdding(null);
              const id = navSlug(name, [...groups.map((group) => group.id), ...navigationGroups.map((group) => group.copyId)]);
              setGroups([...groups, { id, name, custom: true, removed: null, tabs: [{ id: "overview", name: "Overview", custom: true, removed: null }] }]);
              setMessage(`${name} is added with one blank tab.`);
            }}
            onCancel={() => setAdding(null)}
          />
        ) : (
          <Button variant="outline" onClick={() => setAdding("")}>
            <Plus size={14} aria-hidden="true" /> Add heading
          </Button>
        )}
        <p className="nav-settings-message" role="status" aria-live="polite">
          {message}
        </p>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button variant="outline" disabled={!dirty || saving} onClick={() => { setDraft(base); setMessage(""); setError(""); }}>
            Discard changes
          </Button>
          <Button disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save navigation"}
          </Button>
        </div>
      </div>
      <SidebarPreview groups={groups} groupName={groupName} tabName={tabName} />
    </div>
  );
}

// The sidebar as it will read, headings with their tabs; hidden ones left out.
function SidebarPreview({ groups, groupName, tabName }: { groups: MergedGroup[]; groupName: (group: MergedGroup) => string; tabName: (group: MergedGroup, tab: MergedTab) => string }) {
  return (
    <aside className="nav-settings-preview" aria-label="Sidebar preview">
      <strong className="nav-settings-preview-title">Preview</strong>
      <ul>
        {groups.filter((group) => !group.removed && group.tabs.some((tab) => !tab.removed)).map((group) => {
          const Icon = navIcons[group.icon ?? defaultGroupIcon(group.id)].icon;
          return (
            <li key={group.id}>
              <span className="nav-settings-preview-heading">
                <Icon size={16} aria-hidden="true" /> {groupName(group)}
              </span>
              <ul>
                {group.tabs.filter((tab) => !tab.removed).map((tab) => {
                  const TabIcon = tab.icon ? navIcons[tab.icon].icon : null;
                  return (
                    <li key={tabKey(tab)} data-icon={tab.icon}>
                      {TabIcon && <TabIcon size={13} aria-hidden="true" />} {tabName(group, tab)}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

// Choose from the library (with a search box), or Default.
function IconPicker({ label, current, onPick, onClose }: { label: string; current?: NavIconName; onPick: (icon: NavIconName | undefined) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node) && !(event.target as Element).closest?.(".nav-settings-icon")) onClose();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [onClose]);
  const term = query.trim().toLowerCase();
  const icons = useMemo(() => navIconList.filter((icon) => !term || icon.label.toLowerCase().includes(term) || icon.name.includes(term)), [term]);
  return (
    <div
      className="nav-settings-picker"
      role="dialog"
      aria-label={`Icon for ${label}`}
      ref={wrap}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <label className="editor-search">
        <Search size={14} aria-hidden="true" />
        <input type="search" aria-label="Search icons" placeholder="Search icons" value={query} autoFocus onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="nav-settings-icons">
        <button type="button" className="nav-settings-default" aria-pressed={!current} onClick={() => onPick(undefined)}>
          Default
        </button>
        {icons.map(({ name, icon: Icon, label: iconLabel }) => (
          <button key={name} type="button" className="nav-settings-icon-choice" aria-label={iconLabel} title={iconLabel} aria-pressed={current === name} data-icon={name} onClick={() => onPick(name)}>
            <Icon size={18} aria-hidden="true" />
          </button>
        ))}
        {icons.length === 0 && <p className="muted">No icon matches.</p>}
      </div>
    </div>
  );
}

function NameInput({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="nav-settings-name"
      aria-label={label}
      value={text}
      placeholder={placeholder}
      maxLength={60}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => text !== value && onChange(text)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          if (text !== value) onChange(text);
        }
      }}
    />
  );
}

function NewName({ label, onAdd, onCancel }: { label: string; onAdd: (name: string) => void; onCancel: () => void }): ReactNode {
  const [name, setName] = useState("");
  return (
    <form
      className="nav-settings-new"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) onAdd(name.trim());
      }}
    >
      <input aria-label={label} value={name} maxLength={60} autoFocus onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === "Escape" && onCancel()} />
      <Button type="submit" variant="outline" disabled={!name.trim()}>
        Add
      </Button>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  );
}

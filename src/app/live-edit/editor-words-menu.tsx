import { useEffect, useState, type DragEvent, type FormEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, GripVertical, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { placeholderNames } from "../../../shared/copy";
import { moved, navSlug, type MergedGroup, type MergedTab } from "../../../shared/navigation-layout";
import { Button } from "../../components/ui/button";
import { copyDefaults, EDIT_PAGE_SCOPE, useLiveEdit } from "../copy";
import { navigationGroups, navKey, type NavGroup, type NavTab } from "../navigation";
import { usePermissions } from "../permissions";
import { OrphanList } from "./live-edit";
import { useArrangement } from "./nav-editor";
import { WhoSeesChecks } from "./nav-visibility-editor";

// The rail's Words and Menu panels (FLOW-466). Words: search this page's
// wording, the texts changed on it (each with its original and Use original),
// and saved edits that no longer match a screen. Menu: the sidebar's headings
// and tabs, dragged (or moved with the arrow buttons) into order, renamed,
// shown to some roles, removed and restored, all saved with Save changes.
// Edit chrome: its wording isn't wrapped in <T>.

// ---- Words --------------------------------------------------------------------------

type Words = { id: string; text: string; element: HTMLElement };
// The page's wording now on screen, one entry per key.
function pageWords(): Words[] {
  const seen = new Set<string>();
  return [...document.querySelectorAll<HTMLElement>("#main-content [data-copy-id]")].flatMap((element) => {
    const id = element.dataset.copyId!;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, text: (element.textContent ?? "").trim(), element }];
  });
}
const openWords = (element: HTMLElement) => {
  element.scrollIntoView({ block: "nearest" });
  // FLOW-525: words on the page open on a double click; a click selects.
  if (element.closest(EDIT_PAGE_SCOPE)) element.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  else element.click();
};

export function WordsPanel() {
  const live = useLiveEdit();
  const [query, setQuery] = useState("");
  // The page's own text is read after it draws, and again as it changes.
  const [, redraw] = useState(0);
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main || typeof MutationObserver === "undefined") return;
    let timer = 0;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => redraw((n) => n + 1), 50);
    });
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    redraw((n) => n + 1);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);
  const words = pageWords();
  const term = query.trim().toLowerCase();
  const found = term ? words.filter((entry) => entry.text.toLowerCase().includes(term) || entry.id.includes(term)).slice(0, 40) : [];
  const changed = words.filter((entry) => {
    const pending = live.pending[entry.id];
    return pending ? pending.text !== null : live.overrides[entry.id] !== undefined;
  });
  return (
    <div className="editor-words-panel">
      <label className="editor-search">
        <Search size={14} aria-hidden="true" />
        <input type="search" aria-label="Search wording on this page" placeholder="Search wording on this page" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {term && (
        <ul className="editor-words-list" aria-label="Wording found">
          {found.length === 0 ? (
            <li className="muted">Nothing on this page matches.</li>
          ) : (
            found.map((entry) => (
              <li key={entry.id}>
                <button type="button" className="editor-words-item" onClick={() => openWords(entry.element)}>
                  <span>{entry.text || "(empty)"}</span>
                  <small>{entry.id}</small>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      <section aria-label="Changed on this page">
        <h5>{`Changed on this page (${changed.length})`}</h5>
        {changed.length === 0 ? (
          <p className="muted">No wording on this page is changed. Click any words on the page to change them.</p>
        ) : (
          <ul className="editor-words-list">
            {changed.map((entry) => {
              const original = copyDefaults.get(entry.id);
              return (
                <li key={entry.id}>
                  <button type="button" className="editor-words-item" onClick={() => openWords(entry.element)}>
                    <span>{entry.text || "(empty)"}</span>
                    {original !== undefined && <small>{`Was “${original}”`}</small>}
                  </button>
                  {original !== undefined && (
                    <Button
                      variant="ghost"
                      aria-label={`Use original for ${entry.text}`}
                      onClick={() => live.stage(entry.id, null, original, placeholderNames(original))}
                    >
                      <RotateCcw size={14} aria-hidden="true" /> Use original
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <OrphanList />
    </div>
  );
}

// ---- Menu ---------------------------------------------------------------------------

const NAV_MIME = "application/x-flowbase-nav";
type Dragged = { group: string; tab?: string };

export function MenuPanel() {
  const { live, groups, stage, removal, canEdit } = useArrangement();
  const { can } = usePermissions();
  const [open, setOpen] = useState<Dragged | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  if (!canEdit) return <p className="muted">The sidebar is arranged in live edit.</p>;
  const code = (id: string) => navigationGroups.find((group) => group.copyId === id);
  const pending = (id: string, fallback: string) => {
    const edit = live.pending[navKey(id)];
    return edit ? (edit.text ?? fallback) : (live.overrides[navKey(id)] ?? fallback);
  };
  const groupName = (group: MergedGroup) => (group.custom ? (group.name ?? group.id) : pending(group.id, code(group.id)?.name ?? group.id));
  const tabName = (group: MergedGroup, tab: MergedTab) =>
    tab.custom ? (tab.name ?? tab.id) : pending(tab.id, code(group.id)?.tabs.find((each) => each.copyId === tab.id)?.name ?? tab.id);
  // The heading and tab as the sidebar's "Who sees this" reads them.
  const navGroupOf = (group: MergedGroup): NavGroup => {
    const builtin = code(group.id);
    return {
      copyId: group.id,
      name: groupName(group),
      tabs: group.tabs.map((tab) => builtin?.tabs.find((each) => each.copyId === tab.id) ?? { copyId: tab.id, name: tabName(group, tab), to: "" }),
      ...(group.custom ? { custom: true } : {}),
    };
  };
  const shown = groups.filter((group) => !group.removed);
  const say = (text: string) => setMessage(text);
  const setGroup = (id: string, change: (group: MergedGroup) => MergedGroup) => stage(groups.map((group) => (group.id === id ? change(group) : group)));
  const rename = (group: MergedGroup, tab: MergedTab | undefined, name: string) => {
    const custom = tab ? tab.custom : group.custom;
    if (custom) {
      if (tab) setGroup(group.id, (each) => ({ ...each, tabs: each.tabs.map((t) => (t.id === tab.id ? { ...t, name } : t)) }));
      else setGroup(group.id, (each) => ({ ...each, name }));
      return;
    }
    // A built-in name is live wording (nav.<id>).
    const id = tab ? tab.id : group.id;
    const original = tab ? (code(group.id)?.tabs.find((each) => each.copyId === id)?.name ?? id) : (code(id)?.name ?? id);
    live.stage(navKey(id), name === original ? null : name, original, []);
  };
  // Headings: one visible place at a time, past removed ones.
  const moveGroup = (id: string, by: number) => {
    const position = shown.findIndex((group) => group.id === id);
    const target = shown[position + by];
    if (!target) return;
    const index = groups.findIndex((group) => group.id === id);
    stage(moved(groups, index, groups.indexOf(target) - index));
    say(`${groupName(groups[index])} moved ${by < 0 ? "up" : "down"}.`);
  };
  const moveTab = (groupId: string, tabId: string, by: number) => {
    const group = groups.find((each) => each.id === groupId)!;
    const visible = group.tabs.filter((tab) => !tab.removed);
    const position = visible.findIndex((tab) => tab.id === tabId);
    const target = visible[position + by];
    if (!target) return;
    const index = group.tabs.findIndex((tab) => tab.id === tabId);
    setGroup(groupId, (each) => ({ ...each, tabs: moved(each.tabs, index, each.tabs.indexOf(target) - index) }));
  };
  // A drop: a heading before another heading; a tab before another tab of its heading.
  const drop = (from: Dragged, to: Dragged) => {
    if (!from.tab) {
      if (to.tab || from.group === to.group) return;
      const index = groups.findIndex((group) => group.id === from.group);
      const target = groups.findIndex((group) => group.id === to.group);
      const next = [...groups];
      const [item] = next.splice(index, 1);
      next.splice(target > index ? target - 1 : target, 0, item);
      stage(next);
      say(`${groupName(item)} is now above ${groupName(groups[target])}.`);
      return;
    }
    if (from.group !== to.group) {
      // A tab's page lives under its heading's address: it stays there.
      say("A tab stays under its own heading: its page's address and layout belong to that heading.");
      return;
    }
    if (!to.tab || to.tab === from.tab) return;
    const group = groups.find((each) => each.id === from.group)!;
    const index = group.tabs.findIndex((tab) => tab.id === from.tab);
    const target = group.tabs.findIndex((tab) => tab.id === to.tab);
    const tabs = [...group.tabs];
    const [item] = tabs.splice(index, 1);
    tabs.splice(target > index ? target - 1 : target, 0, item);
    setGroup(group.id, (each) => ({ ...each, tabs }));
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
        // Not a menu item.
      }
    },
  });
  const removed = groups.flatMap((group) => [
    ...(group.removed ? [{ key: group.id, name: groupName(group), restore: () => setGroup(group.id, (each) => ({ ...each, removed: null })) }] : []),
    ...group.tabs.flatMap((tab) =>
      tab.removed
        ? [{
            key: `${group.id}.${tab.id}`,
            name: `${groupName(group)} › ${tabName(group, tab)}`,
            restore: () => setGroup(group.id, (each) => ({ ...each, tabs: each.tabs.map((t) => (t.id === tab.id ? { ...t, removed: null } : t)) })),
          }]
        : [],
    ),
  ]);
  const details = (group: MergedGroup, tab?: MergedTab) => {
    const name = tab ? `${groupName(group)} › ${tabName(group, tab)}` : groupName(group);
    const nav = navGroupOf(group);
    const navTab: NavTab | undefined = tab ? nav.tabs.find((each) => each.copyId === tab.id) : undefined;
    const lastTab = Boolean(tab && group.custom && group.tabs.filter((each) => !each.removed).length <= 1);
    return (
      <div className="editor-menu-details" role="group" aria-label={`${name} settings`}>
        <NameField key={name} label={`Name of ${name}`} initial={tab ? tabName(group, tab) : groupName(group)} onSave={(next) => rename(group, tab, next)} />
        {can("users.manage") && (
          <fieldset className="editor-menu-who" aria-label={`Who sees ${name}`}>
            <legend>Who sees this</legend>
            <p className="muted">Hides it from the sidebar, tabs and breadcrumb. The role's permissions still apply.</p>
            <WhoSeesChecks group={nav} tab={navTab} />
          </fieldset>
        )}
        <Button
          variant="destructive-ghost"
          aria-label={`Remove ${name}`}
          disabled={lastTab}
          title={lastTab ? "A heading keeps at least one tab." : undefined}
          onClick={() => {
            if (tab) setGroup(group.id, (each) => ({ ...each, tabs: each.tabs.map((t) => (t.id === tab.id ? { ...t, removed: removal() } : t)) }));
            else setGroup(group.id, (each) => ({ ...each, removed: removal() }));
            setOpen(null);
            say(`${name} is removed. Restore it from Removed below.`);
          }}
        >
          <Trash2 size={14} aria-hidden="true" /> Remove
        </Button>
      </div>
    );
  };
  return (
    <div className="editor-menu-panel">
      <p className="muted editor-hint">Drag headings and tabs into order, or use the arrow buttons. Click one to rename it or choose who sees it.</p>
      {/* FLOW-486: what the sidebar's Settings eye said, now that the sidebar shows none while editing (FLOW-406 AC3). */}
      <p className="muted editor-hint">Settings and live edit are always shown to Admin, so nothing can be locked out.</p>
      <ol className="editor-menu-list" aria-label="Sidebar headings">
        {shown.map((group, position) => {
          const name = groupName(group);
          const tabs = group.tabs.filter((tab) => !tab.removed);
          const isOpen = open?.group === group.id && !open.tab;
          return (
            <li key={group.id} className="editor-menu-heading" {...dragProps({ group: group.id })}>
              <div className="editor-menu-row">
                <GripVertical size={14} aria-hidden="true" className="editor-grip" />
                <button type="button" className="editor-menu-name" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : { group: group.id })}>
                  {name}
                </button>
                <button type="button" aria-label={`Move ${name} up`} disabled={position === 0} onClick={() => moveGroup(group.id, -1)}>
                  <ArrowUp size={13} aria-hidden="true" />
                </button>
                <button type="button" aria-label={`Move ${name} down`} disabled={position === shown.length - 1} onClick={() => moveGroup(group.id, 1)}>
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
              </div>
              {isOpen && details(group)}
              <ol className="editor-menu-tabs" aria-label={`Tabs under ${name}`}>
                {tabs.map((tab, index) => {
                  const label = `${name} › ${tabName(group, tab)}`;
                  const tabOpen = open?.group === group.id && open.tab === tab.id;
                  return (
                    <li key={tab.id} {...dragProps({ group: group.id, tab: tab.id })}>
                      <div className="editor-menu-row">
                        <GripVertical size={14} aria-hidden="true" className="editor-grip" />
                        <button type="button" className="editor-menu-name" aria-label={label} aria-expanded={tabOpen} onClick={() => setOpen(tabOpen ? null : { group: group.id, tab: tab.id })}>
                          {tabName(group, tab)}
                        </button>
                        <button type="button" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => moveTab(group.id, tab.id, -1)}>
                          <ArrowUp size={13} aria-hidden="true" />
                        </button>
                        <button type="button" aria-label={`Move ${label} down`} disabled={index === tabs.length - 1} onClick={() => moveTab(group.id, tab.id, 1)}>
                          <ArrowDown size={13} aria-hidden="true" />
                        </button>
                      </div>
                      {tabOpen && details(group, tab)}
                    </li>
                  );
                })}
              </ol>
              {adding === group.id ? (
                <NameField
                  label={`New tab under ${name}`}
                  initial=""
                  onSave={(tabName) => {
                    setAdding(null);
                    const id = navSlug(tabName, group.tabs.map((tab) => tab.id));
                    setGroup(group.id, (each) => ({ ...each, tabs: [...each.tabs, { id, name: tabName, custom: true, removed: null }] }));
                    say(`${tabName} is added under ${name}: a blank page.`);
                  }}
                  onCancel={() => setAdding(null)}
                />
              ) : (
                <button type="button" className="editor-menu-add" aria-label={`Add tab under ${name}`} onClick={() => setAdding(group.id)}>
                  <Plus size={13} aria-hidden="true" /> Tab
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {adding === "" ? (
        <NameField
          label="New heading"
          initial=""
          onSave={(name) => {
            setAdding(null);
            const id = navSlug(name, [...groups.map((group) => group.id), ...navigationGroups.map((group) => group.copyId)]);
            stage([...groups, { id, name, custom: true, removed: null, tabs: [{ id: "overview", name: "Overview", custom: true, removed: null }] }]);
            say(`${name} is added with one blank tab.`);
          }}
          onCancel={() => setAdding(null)}
        />
      ) : (
        <Button variant="outline" onClick={() => setAdding("")}>
          <Plus size={14} aria-hidden="true" /> Add heading
        </Button>
      )}
      <section aria-label="Removed headings and tabs">
        <h5>{`Removed (${removed.length})`}</h5>
        {removed.length === 0 ? (
          <p className="muted">Nothing is removed.</p>
        ) : (
          <ul className="editor-deleted-list">
            {removed.map((item) => (
              <li key={item.key}>
                <span>{item.name}</span>
                <Button variant="ghost" aria-label={`Restore ${item.name}`} onClick={item.restore}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="editor-menu-message" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}

function NameField({ label, initial, onSave, onCancel }: { label: string; initial: string; onSave: (name: string) => void; onCancel?: () => void }) {
  const [name, setName] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && name.trim() !== initial) onSave(name.trim());
  };
  return (
    <form className="editor-menu-name-form" onSubmit={submit}>
      <input
        aria-label={label}
        value={name}
        maxLength={60}
        autoFocus={!initial}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "Escape") onCancel?.();
        }}
      />
      <Button type="submit" variant="outline" disabled={!name.trim() || name.trim() === initial}>
        {initial ? "Rename" : "Add"}
      </Button>
      {onCancel && (
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </form>
  );
}

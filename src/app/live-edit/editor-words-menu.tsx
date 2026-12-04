import { useEffect, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import { placeholderNames } from "../../../shared/copy";
import { Button } from "../../components/ui/button";
import { copyDefaults, EDIT_PAGE_SCOPE, useLiveEdit } from "../copy";
import { OrphanList } from "./live-edit";

// The rail's Words panel (FLOW-466): search this page's wording, the texts
// changed on it (each with its original and Use original), and saved edits
// that no longer match a screen. The Menu panel that was here moved to
// Settings › Navigation (FLOW-539).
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

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { T } from "../../app/copy";

// Folding cards (FLOW-347). A card starts open or closed as its screen says;
// once the person folds or unfolds it, this device remembers that for them
// (FLOW-347 A1), per page and card. Folding never touches the saved layout.

const storageKey = (userId: string, pageKey: string, cardKey: string) =>
  `flowbase.card-fold.${userId}.${pageKey}.${cardKey}`;

function readFolded(key: string): boolean | null {
  try {
    const value = window.localStorage.getItem(key);
    return value === "closed" ? true : value === "open" ? false : null;
  } catch {
    return null;
  }
}

function writeFolded(key: string, folded: boolean) {
  try {
    window.localStorage.setItem(key, folded ? "closed" : "open");
  } catch {
    // Private windows and blocked storage: folding still works for the visit.
  }
}

export function useCardFold({ userId, pageKey, cardKey, defaultOpen }: {
  userId: string | null;
  pageKey: string;
  cardKey: string;
  defaultOpen: boolean;
}): [boolean, () => void, (folded: boolean) => void] {
  const key = userId ? storageKey(userId, pageKey, cardKey) : null;
  const [folded, setFolded] = useState(() => (key ? readFolded(key) : null) ?? !defaultOpen);
  const set = useCallback((next: boolean) => {
    setFolded(next);
    if (key) writeFolded(key, next);
  }, [key]);
  return [folded, () => set(!folded), set];
}

type FoldCard = { folded: boolean; set: (value: boolean) => void };
type FoldRegistry = { cards: Map<string, FoldCard>; register: (id: string, card: FoldCard | null) => void };
export const FoldAllContext = createContext<FoldRegistry | null>(null);

export function FoldAllProvider({ children }: { children: ReactNode }) {
  const [cards, setCards] = useState(() => new Map<string, FoldCard>());
  const register = useCallback((id: string, card: FoldCard | null) => {
    setCards((current) => {
      const next = new Map(current);
      if (card) next.set(id, card);
      else next.delete(id);
      return next;
    });
  }, []);
  return <FoldAllContext.Provider value={{ cards, register }}>{children}</FoldAllContext.Provider>;
}

export function FoldAllButton() {
  const registry = useContext(FoldAllContext);
  if (!registry?.cards.size) return null;
  const expand = [...registry.cards.values()].some((card) => card.folded);
  return <button type="button" className="fold-all" aria-pressed={!expand}
    onClick={() => registry.cards.forEach((card) => card.set(!expand))}>
    {expand ? <T id="shared.fold-all.expand">Expand all</T> : <T id="shared.fold-all.collapse">Collapse all</T>}
  </button>;
}

// A screen that folds all its cards (the event page, FLOW-350) says so once for
// a group of cards: each card in it gets the arrow and starts open or closed as
// the group says, unless the card says otherwise. Cards nested inside a card
// don't inherit it.
export const SectionFoldContext = createContext<{ defaultOpen: boolean } | null>(null);

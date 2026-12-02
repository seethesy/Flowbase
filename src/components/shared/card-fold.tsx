import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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
type FoldHost = { id: string; rank: number };
type FoldRegistry = {
  cards: Map<string, FoldCard>;
  register: (id: string, card: FoldCard | null) => void;
  hosts: FoldHost[];
  host: (id: string, rank: number | null) => void;
};
export const FoldAllContext = createContext<FoldRegistry | null>(null);

export function FoldAllProvider({ children }: { children: ReactNode }) {
  const [cards, setCards] = useState(() => new Map<string, FoldCard>());
  const [hosts, setHosts] = useState<FoldHost[]>([]);
  const register = useCallback((id: string, card: FoldCard | null) => {
    setCards((current) => {
      const next = new Map(current);
      if (card) next.set(id, card);
      else next.delete(id);
      return next;
    });
  }, []);
  const host = useCallback((id: string, rank: number | null) => {
    setHosts((current) => {
      const rest = current.filter((entry) => entry.id !== id);
      return rank === null ? rest : [...rest, { id, rank }];
    });
  }, []);
  return <FoldAllContext.Provider value={{ cards, register, hosts, host }}>{children}</FoldAllContext.Provider>;
}

// FLOW-421: the fold-all control is quiet text, "Expand ⌄" while any card on
// the page is folded and "Collapse ⌃" otherwise, styled like the section tab
// text. It folds or unfolds every card on the page (FLOW-383).
export function FoldAllButton() {
  const registry = useContext(FoldAllContext);
  if (!registry?.cards.size) return null;
  const expand = [...registry.cards.values()].some((card) => card.folded);
  return <button type="button" className="fold-all" aria-pressed={!expand}
    onClick={() => registry.cards.forEach((card) => card.set(!expand))}>
    {expand ? <T id="shared.fold-all.expand">Expand</T> : <T id="shared.fold-all.collapse">Collapse</T>}
    {expand ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
  </button>;
}

// Where the control sits (FLOW-421): at the right end of the page's top row.
// Each place that can hold it offers itself with a rank, and the highest rank
// on the page shows it: the back arrow's row (FLOW-397) first, then the page
// heading, else the top right of the content.
export const FOLD_ALL_RANK = { backLink: 2, pageHeading: 1, page: 0 } as const;
export function FoldAllSlot({ rank }: { rank: number }) {
  const registry = useContext(FoldAllContext);
  const id = useId();
  const host = registry?.host;
  useEffect(() => {
    if (!host) return;
    host(id, rank);
    return () => host(id, null);
  }, [host, id, rank]);
  if (!registry) return null;
  const owner = registry.hosts.reduce<FoldHost | null>((best, entry) => (!best || entry.rank > best.rank ? entry : best), null);
  return owner?.id === id ? <FoldAllButton /> : null;
}

// FLOW-422: a page grid's block learns whether its card is folded, so a folded
// card takes only its header's height. The outermost foldable card in a block
// reports; cards inside it don't.
export const BlockFoldContext = createContext<((id: string, folded: boolean | null) => void) | null>(null);

// A screen that folds all its cards (the event page, FLOW-350) says so once for
// a group of cards: each card in it gets the arrow and starts open or closed as
// the group says, unless the card says otherwise. Cards nested inside a card
// don't inherit it.
export const SectionFoldContext = createContext<{ defaultOpen: boolean } | null>(null);

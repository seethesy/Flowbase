import { useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BlockFoldClaimContext, BlockFoldConfigContext } from "../../components/shared/card-fold";
import { FoldBody, useCardFolding } from "../../components/shared";

// FLOW-535: a Notes organizer folds like other cards. With the Admin's
// "People can collapse this card" on (FLOW-463) it shows a fold chevron and
// folds to its header, remembered per person (FLOW-422/347). A note without a
// heading uses its first line as the folded label. A Notes block whose own
// card already folds (a Section) claims the setting, so it gets one chevron.
export function NotesFold({ label, foldKey, children }: { label: string; foldKey: string; children: ReactNode }) {
  const config = useContext(BlockFoldConfigContext);
  const claimed = useRef(false);
  const claim = useCallback(() => {
    claimed.current = true;
  }, []);
  const [own, setOwn] = useState(false);
  // Children's layout effects run first: a card inside that took the setting
  // has claimed it by now. Otherwise this block folds itself, before paint.
  useLayoutEffect(() => {
    setOwn(Boolean(config?.allowed) && !claimed.current);
  }, [config?.allowed]);
  if (!own) return <BlockFoldClaimContext.Provider value={claim}>{children}</BlockFoldClaimContext.Provider>;
  return <OwnFold label={label} foldKey={foldKey}>{children}</OwnFold>;
}

function OwnFold({ label, foldKey, children }: { label: string; foldKey: string; children: ReactNode }) {
  // FLOW-583: a Note is as tall in the editor as on the page, folded too, so
  // it doesn't keep its folded body's space while editing (FLOW-422 AC4).
  const fold = { ...useCardFolding({ label, cardKey: foldKey, collapsible: false }), keepSpace: false };
  return (
    <section className={fold.folded ? "layout-notes-fold is-folded" : "layout-notes-fold"} aria-label={label}>
      <div className="layout-notes-fold__head">
        <span className="layout-notes-fold__label">{label}</span>
        {fold.arrow}
      </div>
      <FoldBody fold={fold}>{children}</FoldBody>
    </section>
  );
}

// The folded label: the note's title, else its first line.
export function noteLabel(title: string | undefined, text: string, fallback: string) {
  const first = text.split("\n").map((line) => line.trim()).find(Boolean);
  return title?.trim() || first?.slice(0, 80) || fallback;
}

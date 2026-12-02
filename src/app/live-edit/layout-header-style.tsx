import { useState } from "react";
import { Palette } from "lucide-react";
import type { BlockStyle } from "../../../shared/layout";
import { inlineSpacing, StylePopover } from "./layout-style";

// A heading's Style button in live edit (FLOW-432). Edit chrome, so its
// wording isn't wrapped in <T>.
export default function HeaderStyleButton({ name, style, onChange }: { name: string; style: BlockStyle | undefined; onChange: (style: BlockStyle | undefined) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="layout-header-style" aria-label={`Style ${name}`} title="Style" onClick={() => setOpen(true)}>
        <Palette size={14} />
      </button>
      {open && <StylePopover style={style} title={false} spacing={inlineSpacing} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  );
}

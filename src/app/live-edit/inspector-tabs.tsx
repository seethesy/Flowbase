import { RoundCheck } from "../../components/ui/round-check";
import { useEditor } from "./editor-context";

// The selected element's tabs in the floating inspector (FLOW-455 frame). The
// Layout tab holds Snap to grid or Free (FLOW-462, with Bring forward and
// Send back for a free element), "Fill the whole space" (FLOW-461) and Lock. Content, Style
// and Visibility open today's card builder and Style popover until FLOW-459
// brings their full contents. Edit chrome: not wrapped in <T>.

const tabs = [
  { id: "content", label: "Content" },
  { id: "layout", label: "Layout" },
  { id: "style", label: "Style" },
  { id: "visibility", label: "Visibility" },
] as const;

export function InspectorTabs({
  name,
  fill,
  onFill,
  locked,
  onLock,
  onEdit,
  onStyle,
  hidePhone,
  onHidePhone,
  free,
  onFree,
  onRestack,
}: {
  name: string;
  fill: boolean;
  onFill: (fill: boolean) => void;
  locked: boolean;
  onLock: (locked: boolean) => void;
  onEdit?: () => void;
  onStyle: () => void;
  hidePhone?: boolean;
  onHidePhone?: (on: boolean) => void;
  // FLOW-462: placed freely inside its cell.
  free?: boolean;
  onFree?: (free: boolean) => void;
  onRestack?: (direction: "forward" | "back") => void;
}) {
  const editor = useEditor();
  const current = tabs.some((tab) => tab.id === editor?.inspectorTab) ? editor!.inspectorTab : "layout";
  return (
    <div className="layout-inspector-tabs">
      <div role="tablist" aria-label={`${name} settings`} className="layout-inspector-tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`inspector-tab-${tab.id}`}
            aria-selected={current === tab.id}
            aria-controls={`inspector-panel-${tab.id}`}
            onClick={() => editor?.setInspectorTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`inspector-panel-${current}`} aria-labelledby={`inspector-tab-${current}`} className="layout-inspector-panel">
        {current === "content" &&
          (onEdit ? (
            <button type="button" className="layout-inspector-action" onClick={onEdit}>
              {`Edit ${name}…`}
            </button>
          ) : (
            <p className="muted">This card's content is set by the page.</p>
          ))}
        {current === "layout" && (
          <>
            {onFree && (
              <>
                <div className="layout-inspector-segments" role="group" aria-label="Placement">
                  <button type="button" aria-pressed={!free} disabled={locked} onClick={() => free && onFree(false)}>
                    Snap to grid
                  </button>
                  <button type="button" aria-pressed={Boolean(free)} disabled={locked} onClick={() => !free && onFree(true)}>
                    Free
                  </button>
                </div>
                <p className="muted layout-inspector-hint">
                  {free
                    ? "Sits anywhere in its cell, at the same % position on every screen. Drag it or its handles; the arrow keys nudge it."
                    : "Fills its cell, one element per cell."}
                </p>
                {free && onRestack && (
                  <div className="layout-inspector-row">
                    <button type="button" className="layout-inspector-action" disabled={locked} onClick={() => onRestack("forward")}>
                      Bring forward
                    </button>
                    <button type="button" className="layout-inspector-action" disabled={locked} onClick={() => onRestack("back")}>
                      Send back
                    </button>
                  </div>
                )}
              </>
            )}
            {!free && (
              <>
                <label className="layout-inspector-check">
                  <RoundCheck checked={fill} onChange={(event) => onFill(event.target.checked)} />
                  <span>Fill the whole space</span>
                </label>
                <p className="muted layout-inspector-hint">
                  {fill ? "Fills its cell, as tall as the tallest card in its row." : "Keeps its own height: its row's set height at least."}
                </p>
              </>
            )}
            <label className="layout-inspector-check">
              <RoundCheck checked={locked} onChange={(event) => onLock(event.target.checked)} />
              <span>Locked</span>
            </label>
          </>
        )}
        {current === "style" && (
          <button type="button" className="layout-inspector-action" onClick={onStyle}>
            Colors, border and spacing…
          </button>
        )}
        {current === "visibility" && (
          <>
            {onHidePhone && (
              <label className="layout-inspector-check">
                <RoundCheck checked={Boolean(hidePhone)} onChange={(event) => onHidePhone(event.target.checked)} />
                <span>Hide on phone</span>
              </label>
            )}
            <button type="button" className="layout-inspector-action" onClick={onStyle}>
              Who sees this…
            </button>
          </>
        )}
      </div>
    </div>
  );
}

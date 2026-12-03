import { fireEvent, screen } from "@testing-library/react";
import { useLiveEdit } from "../../src/app/copy";
import { EditorProvider } from "../../src/app/live-edit/editor-context";
import EditorShell from "../../src/app/live-edit/editor-shell";
import { LiveEditControls } from "../../src/app/live-edit/live-edit";

// The Workspace Builder's Edit page button and, while editing, its top bar
// (FLOW-455), for unit tests that mount a screen without the app shell.
function Shell() {
  const live = useLiveEdit();
  return live.editing ? <EditorShell pageName="Test page" /> : null;
}
export function EditorControls() {
  return (
    <EditorProvider userId={null}>
      <LiveEditControls />
      <Shell />
    </EditorProvider>
  );
}
export const startEditing = () => fireEvent.click(screen.getByRole("button", { name: "Edit page" }));
export const saveButton = () => screen.getByRole("button", { name: "Save changes" });
// Save changes ▾ › Save and exit.
export function saveAndExit() {
  fireEvent.click(saveButton());
  fireEvent.click(screen.getByRole("menuitem", { name: "Save and exit" }));
}

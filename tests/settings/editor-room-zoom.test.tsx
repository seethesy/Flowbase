import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "../../src/app/copy";
import { defaultPrefs, readPrefs } from "../../src/app/live-edit/editor-context";
import { Selectable } from "../../src/app/live-edit/selectable";
import { screenScale, setPageZoom } from "../../src/components/shared/screen-scale";
import { EditorControls, startEditing } from "./editor-controls";
import { TestAuth } from "../auth-provider";

// FLOW-482: the header's Edit page button is a round pencil with no label.
// FLOW-486: the docked panel and the inspector share one dock as tabs; the
// dock is resizable and remembered; Ctrl+\ and Hide panels hide it.
// FLOW-490: the top bar's zoom control (Fit, 100%, − and +, Ctrl+0), kept per
// Admin on this device; pointer math reads the zoom only inside the page.

const USER = "38000000-0000-4000-8000-000000000002";
// EditorControls mounts the editor for no user: its prefs are "anonymous".
const PREFS = "flowbase.editor-prefs.anonymous";

function mount() {
  vi.mocked(fetch).mockImplementation(async (input) => {
    if (String(input) === "/api/copy") return Response.json({});
    return Response.json({ error: { code: "NOT_FOUND", message: "Not found", requestId: "r" } }, { status: 404 });
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TestAuth>
        <CopyProvider canEdit canEditLayout userId={USER}>
          <EditorControls>
            <Selectable selectionKey="heading:test" kind="heading" label="Test heading">
              Test heading
            </Selectable>
          </EditorControls>
        </CopyProvider>
      </TestAuth>
    </QueryClientProvider>,
  );
}
const rail = (name: string) => within(screen.getByRole("navigation", { name: "Editor tools" })).getByRole("button", { name });
const dock = () => screen.queryByRole("region", { name: "Editor dock" });
const level = () => screen.getByLabelText("Zoom level");
const stored = () => JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Record<string, unknown>;

beforeEach(() => {
  localStorage.clear();
  document.body.className = "";
});

describe("FLOW-482: the Edit page button", () => {
  it("is named and titled Edit page and shows no text", () => {
    mount();
    const button = screen.getByRole("button", { name: "Edit page" });
    expect(button).toHaveAttribute("title", "Edit page");
    expect(button.textContent).toBe("");
    expect(button.querySelector("svg")).not.toBeNull();
    startEditing();
    expect(screen.queryByRole("button", { name: "Edit page" })).toBeNull();
    expect(screen.getByRole("toolbar", { name: "Page editor" })).toBeInTheDocument();
  });
});

describe("FLOW-486: one dock", () => {
  it("shows the open panel and the inspector as tabs; selecting switches to Inspector, Esc back (AC3)", async () => {
    mount();
    startEditing();
    // The inspector is docked by default: one dock, no tabs yet.
    expect(dock()).not.toBeNull();
    expect(within(dock()!).queryByRole("tablist")).toBeNull();
    fireEvent.click(rail("Menu"));
    const tabs = within(dock()!).getByRole("tablist", { name: "Dock tabs" });
    expect(within(tabs).getByRole("tab", { name: "Menu" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("complementary", { name: "Menu panel" })).toBeVisible();
    expect(screen.getAllByRole("region", { name: "Editor dock" })).toHaveLength(1);

    fireEvent.pointerDown(screen.getByRole("group", { name: "Test heading" }));
    expect(within(tabs).getByRole("tab", { name: "Inspector" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeVisible();
    // The panel stays mounted behind its tab.
    expect(document.querySelector('aside[aria-label="Menu panel"]')).toHaveAttribute("hidden");

    // The rail's Menu brings its tab forward instead of closing it.
    fireEvent.click(rail("Menu"));
    expect(within(tabs).getByRole("tab", { name: "Menu" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(within(tabs).getByRole("tab", { name: "Inspector" }));
    // Esc selects the heading's parent (none here): back to the Menu tab.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(within(tabs).getByRole("tab", { name: "Menu" })).toHaveAttribute("aria-selected", "true");
    expect(document.body).toHaveClass("workspace-dock");
  });

  it("resizes from its inner edge within 240–480 px and remembers the width (AC4)", () => {
    mount();
    startEditing();
    const edge = screen.getByRole("separator", { name: "Resize dock" });
    expect(edge).toHaveAttribute("aria-valuenow", "320");
    fireEvent.keyDown(edge, { key: "ArrowLeft", shiftKey: true });
    expect(stored().dockWidth).toBe(368);
    for (let i = 0; i < 10; i += 1) fireEvent.keyDown(screen.getByRole("separator", { name: "Resize dock" }), { key: "ArrowLeft", shiftKey: true });
    expect(stored().dockWidth).toBe(480);
    expect(document.documentElement.style.getPropertyValue("--editor-dock")).toBe("480px");
    expect(readPrefs(null).dockWidth).toBe(480);
  });

  it("Ctrl+\\ and Hide panels hide the dock and floating panels, and show them again (AC5)", () => {
    mount();
    startEditing();
    fireEvent.click(rail("Words"));
    expect(dock()).not.toBeNull();
    fireEvent.keyDown(document, { key: "\\", code: "Backslash", ctrlKey: true });
    expect(dock()).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Words panel" })).toBeNull();
    expect(screen.getByRole("button", { name: "Hide panels" })).toHaveAttribute("aria-pressed", "true");
    // The rail stays.
    expect(rail("Words")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "\\", code: "Backslash", metaKey: true });
    expect(dock()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide panels" }));
    expect(dock()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide panels" }));
    expect(screen.getByRole("complementary", { name: "Words panel" })).toBeVisible();
  });
});

describe("FLOW-490: the zoom control", () => {
  it("Fit by default; 100%, − and + step by 10% between 50% and 150%; Ctrl+0 returns to Fit; the choice is kept (AC2)", () => {
    mount();
    startEditing();
    const zoom = screen.getByRole("group", { name: "Zoom" });
    expect(within(zoom).getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(zoom).getByRole("button", { name: "100%" }));
    expect(level()).toHaveTextContent("100%");
    fireEvent.click(within(zoom).getByRole("button", { name: "Zoom out" }));
    expect(level()).toHaveTextContent("90%");
    expect(stored().zoom).toBe(90);
    for (let i = 0; i < 8; i += 1) fireEvent.click(within(zoom).getByRole("button", { name: "Zoom in" }));
    expect(level()).toHaveTextContent("150%");
    expect(within(zoom).getByRole("button", { name: "Zoom in" })).toBeDisabled();
    expect(document.documentElement.style.getPropertyValue("--page-zoom")).toBe("1.5");
    fireEvent.keyDown(document, { key: "0", code: "Digit0", ctrlKey: true });
    expect(within(zoom).getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
    expect(stored().zoom).toBe("fit");
  });

  it("Ctrl+scroll zooms in and out", () => {
    mount();
    startEditing();
    fireEvent.click(screen.getByRole("button", { name: "100%" }));
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true }));
    });
    expect(level()).toHaveTextContent("110%");
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, metaKey: true, cancelable: true }));
    });
    expect(level()).toHaveTextContent("100%");
    // A plain scroll scrolls.
    act(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: 200, cancelable: true }));
    });
    expect(level()).toHaveTextContent("100%");
  });
});

describe("stored preferences and the page scale", () => {
  it("brings a stored dock width and zoom into range", () => {
    localStorage.setItem(PREFS, JSON.stringify({ dockWidth: 900, zoom: 20 }));
    expect(readPrefs(null)).toMatchObject({ dockWidth: 480, zoom: 50 });
    localStorage.setItem(PREFS, JSON.stringify({ dockWidth: "wide", zoom: "big" }));
    expect(readPrefs(null)).toMatchObject({ dockWidth: defaultPrefs.dockWidth, zoom: "fit" });
  });

  it("scales only what is inside the zoomed page while editing", () => {
    const page = document.createElement("div");
    page.className = "page-zoom";
    const inside = document.createElement("span");
    page.append(inside);
    const outside = document.createElement("span");
    document.body.append(page, outside);
    setPageZoom(0.75);
    expect(screenScale(inside)).toBe(1);
    document.body.classList.add("workspace-editing");
    expect(screenScale(inside)).toBe(0.75);
    expect(screenScale(outside)).toBe(1);
    setPageZoom(1);
    page.remove();
    outside.remove();
  });
});

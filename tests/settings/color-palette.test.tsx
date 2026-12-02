import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { CopyProvider, useLiveEdit } from "../../src/app/copy";
import { LiveEditControls } from "../../src/app/live-edit/live-edit";
import { ColorPalette } from "../../src/app/live-edit/color-palette";
import { flowbaseColors } from "../../shared/layout-palette";

// FLOW-456: every live-edit color control shows the Flowbase colors, then the
// Admin's saved colors; adding and removing one is saved with the live-edit Save.

function Harness() {
  const live = useLiveEdit();
  const [color, setColor] = useState<string | undefined>();
  return (
    <>
      <LiveEditControls />
      {live.editing && (
        <>
          <ColorPalette label="Background color" value={color} onChange={setColor} />
          <ColorPalette label="Text color" value={undefined} onChange={() => {}} />
        </>
      )}
      <output data-testid="picked">{color ?? ""}</output>
    </>
  );
}

function mount(saved: string[] | null) {
  const puts: unknown[] = [];
  let current = saved;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    if (path === "/api/layout-palette" && method === "GET")
      return Response.json({ palette: current ? { version: 1, colors: current } : null });
    if (path === "/api/layout-palette" && method === "PUT") {
      const body = JSON.parse(String(init?.body)) as { version: 1; colors: string[] };
      puts.push(body);
      current = body.colors;
      return Response.json({ palette: body });
    }
    if (path === "/api/copy") return Response.json({});
    return Response.json({ error: { code: "NOT_FOUND", message: "Not found", requestId: "r" } }, { status: 404 });
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CopyProvider canEdit canEditLayout>
        <Harness />
      </CopyProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit screen text" }));
  return { puts };
}

const background = () => screen.getByRole("group", { name: "Background color: Flowbase colors" });
const yours = (label = "Background color") => screen.getByRole("group", { name: `${label}: Your colors` });

it("shows the Flowbase colors in order, named, then Your colors (AC2)", async () => {
  mount(["#0f766e"]);
  const names = within(background()).getAllByRole("button").map((button) => button.getAttribute("aria-label"));
  expect(names).toEqual(flowbaseColors.map((color) => `Background color: ${color.name} ${color.hex}`));
  expect(within(background()).getByRole("button", { name: "Background color: Flowbase green #327459" })).toHaveAttribute(
    "title",
    "Flowbase green #327459",
  );
  expect(await within(yours()).findByRole("button", { name: "Background color: Your color #0f766e" })).toBeInTheDocument();
  fireEvent.click(within(background()).getByRole("button", { name: "Background color: Red #a91e34" }));
  expect(screen.getByTestId("picked")).toHaveTextContent("#a91e34");
  // The hex input stays.
  expect(screen.getByRole("textbox", { name: "Background color hex" })).toHaveValue("#a91e34");
});

it("adds a color for every control and saves it with Save (AC3)", async () => {
  const { puts } = mount([]);
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toBeDisabled();
  fireEvent.click(within(yours()).getByRole("button", { name: "+ Add color (hex)" }));
  fireEvent.change(within(yours()).getByRole("textbox", { name: "Background color: new color hex" }), { target: { value: "#327459" } });
  fireEvent.click(within(yours()).getByRole("button", { name: "Add" }));
  expect(within(yours()).getByRole("alert")).toHaveTextContent("That's already a Flowbase color.");
  fireEvent.change(within(yours()).getByRole("textbox", { name: "Background color: new color hex" }), { target: { value: "#0F766E" } });
  fireEvent.click(within(yours()).getByRole("button", { name: "Add" }));
  // Shared by every color control.
  expect(within(yours("Text color")).getByRole("button", { name: "Text color: Your color #0f766e" })).toBeInTheDocument();
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(puts).toEqual([{ version: 1, colors: ["#0f766e"] }]));
});

it("removes a saved color with its ✕", async () => {
  const { puts } = mount(["#0f766e", "#123456"]);
  fireEvent.click(await within(yours()).findByRole("button", { name: "Remove #0f766e from Your colors" }));
  expect(within(yours()).queryByRole("button", { name: /#0f766e/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(puts).toEqual([{ version: 1, colors: ["#123456"] }]));
});

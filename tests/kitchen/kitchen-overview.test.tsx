import { TestAuth } from "../auth-provider";
import { render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { KitchenOverviewPage } from "../../src/features/kitchen/kitchen-overview";
import { queryClient } from "../../src/app/queryClient";
import type { KitchenOverview } from "../../shared/kitchen-overview";

// Kitchen › Overview's table (FLOW-404): the seven default columns, Who and
// Progress shown, and read-only cells for someone who can't edit.
const cook = "40400000-0000-4000-8000-000000000001";
const lead = "40400000-0000-4000-8000-000000000002";
const overview = (canEdit: boolean): KitchenOverview => ({
  rows: [
    {
      lineId: "40400000-0000-4000-8000-000000000010",
      eventId: "40400000-0000-4000-8000-000000000020",
      eventTitle: "Harvest dinner",
      date: "2026-12-03",
      foodReadyTime: "17:30",
      guestCount: 80,
      menuItem: "Squash soup",
      course: "Starters",
      servingSize: 80,
      specialRequests: "Vegan option",
      allergies: ["Milk"],
      notes: "Vegan option",
      assigneeIds: [cook, lead],
      progress: "in_progress",
    },
  ],
  staff: [
    { id: cook, name: "Casey Cook", kitchen: true },
    { id: lead, name: "Lee Lead", kitchen: true },
  ],
  canEdit,
});

beforeEach(() => queryClient.clear());

function mount(canEdit: boolean) {
  vi.mocked(fetch).mockImplementation(async (input) => {
    if (String(input) === "/api/kitchen/overview") return Response.json(overview(canEdit));
    throw new Error(`Unexpected request ${String(input)}`);
  });
  render(
    <TestAuth>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <KitchenOverviewPage />
        </MemoryRouter>
      </QueryClientProvider>
    </TestAuth>,
  );
}

it("AC1: shows the seven default columns, Who's people and a labelled Progress", async () => {
  mount(true);
  const row = await screen.findByRole("row", { name: /Squash soup/ });
  expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
    "Date", "Event", "Menu item", "# Guests", "Who", "Progress", "Notes",
  ]);
  expect(row.textContent).toContain("Casey Cook, Lee Lead");
  expect(within(row).getByText("In progress").closest(".status-pill--progress-in_progress")).not.toBeNull();
  // Allergies and Serving size left the default set.
  expect(row.textContent).not.toContain("Milk");
  // Who, Progress and Notes are inline editors.
  expect(within(row).getAllByRole("button").length).toBeGreaterThanOrEqual(3);
});

it("AC5: someone who can't edit the kitchen menu sees read-only cells", async () => {
  mount(false);
  const row = await screen.findByRole("row", { name: /Squash soup/ });
  expect(row.textContent).toContain("Casey Cook, Lee Lead");
  // Only the row's open button: no inline editors.
  expect(within(row).queryAllByRole("button").length).toBeLessThanOrEqual(1);
});

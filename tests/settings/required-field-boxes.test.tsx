import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { emptyLayout } from "../../shared/layout";
import { defaultFieldBoxes } from "../../src/app/live-edit/field-card";
import FieldCardEditor from "../../src/app/live-edit/field-card-editor";
import { PageLayoutProvider, type PageLayout } from "../../src/app/live-edit/layout-context";
import { TestAuth } from "../auth-provider";

// FLOW-431: no field box is undeletable; the Event (title) box gets the same
// Hide and Delete as any other.
describe("required field boxes (FLOW-431)", () => {
  it("shows Hide and Delete on the Event box", async () => {
    const layout: PageLayout = { pageKey: "events.detail", record: null, saved: null, doc: emptyLayout(), editing: true, update: vi.fn(), reset: vi.fn(), dirty: false };
    render(
      <TestAuth>
        <PageLayoutProvider value={layout}>
          <FieldCardEditor cardKey="event-facts" source="events" row={{ title: "Synthetic Gala", guestCount: 80 }} title="Event details"
            container={defaultFieldBoxes(["title", "guestCount"])} custom={false} />
        </PageLayoutProvider>
      </TestAuth>,
    );
    expect(await screen.findByRole("button", { name: "Hide Event" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Event" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide Guests" })).toBeTruthy();
  });
});

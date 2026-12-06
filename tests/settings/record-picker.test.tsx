import { cleanup, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "../../src/app/queryClient";
import { CardContent } from "../../src/app/live-edit/card-builder";
import { cardConfigSchema, operatorsFor, type CardConfig } from "../../shared/layout";
import { fieldDef, fieldRegistry, sourceKeys, type SourceKey } from "../../shared/fields";
import {
  isRecordId,
  pickerSource,
  recordPickKey,
  recordPickerDetailPath,
  recordPickerNouns,
  recordPickerOffered,
  recordPickerSearchPath,
  recordPickerShown,
} from "../../shared/record-picker";
import { fieldRoute } from "../../worker/fields";
import { TestAuth } from "../auth-provider";

// FLOW-585: a Fields organizer off its source's record page lets each viewer
// pick the record it shows.

const fields = (source: CardConfig["source"], picker?: boolean): CardConfig =>
  cardConfigSchema.parse({
    title: "Event details",
    source,
    ...(picker !== undefined && { picker }),
    display: { type: "boxes", grid: { rows: [{ height: 60, cols: [10000] }] }, boxes: [{ id: "title", kind: "field", field: "title", x: 0, y: 0, w: 1, h: 1 }] },
  });
const events = { type: "list", list: "events" } as const;
const id = "e0000000-0000-4000-8000-0000000000b2";

describe("where the picker is offered", () => {
  it("offers it to a Fields organizer over a main list, off that source's record page (AC3)", () => {
    expect(recordPickerOffered(fields(events), null)).toBe(true);
    expect(recordPickerOffered(fields(events), "clients")).toBe(true);
    // On an Event page, an Events Fields organizer shows that page's event.
    expect(recordPickerOffered(fields(events), "events")).toBe(false);
    expect(recordPickerOffered(fields({ type: "record" }), null)).toBe(false);
    const table = cardConfigSchema.parse({ title: "Upcoming", source: events, display: { type: "table", columns: [{ key: "title" }] } });
    expect(recordPickerOffered(table, null)).toBe(false);
    // A Card or Note organizer (FLOW-580) keeps an unused Events source.
    for (const organizer of ["card", "note"] as const) expect(recordPickerOffered({ ...fields(events), organizer }, null)).toBe(false);
  });

  it("hides sources with no record list", () => {
    expect(pickerSource(fields({ type: "list", list: "working-staff" }))).toBeNull();
    for (const source of sourceKeys.filter((key) => key.startsWith("settings-")))
      expect(pickerSource(fields({ type: "list", list: source }))).toBeNull();
  });

  it("shows it only when saved on and still offered", () => {
    expect(recordPickerShown(fields(events, true), null)).toBe("events");
    expect(recordPickerShown(fields(events), null)).toBeNull();
    expect(recordPickerShown(fields(events, true), "events")).toBeNull();
  });
});

describe("what the picker asks for", () => {
  it("searches each pickable source by its name field and opens a record by its detail route", () => {
    for (const source of Object.keys(recordPickerNouns) as SourceKey[]) {
      const def = fieldRegistry[source];
      const title = fieldDef(source, def.titleField);
      expect(title?.filterable && operatorsFor(title.type).includes("contains"), `${source} searches by ${def.titleField}`).toBe(true);
      const search = new URL(recordPickerSearchPath(source, "gal"), "https://flowbase.test");
      expect(fieldRoute(search.pathname), `${source} list`).toMatchObject({ source, detail: false });
      expect(JSON.parse(search.searchParams.get("where")!)).toEqual([{ field: def.titleField, op: "contains", value: "gal" }]);
      const detail = new URL(recordPickerDetailPath(source, id, []), "https://flowbase.test");
      expect(fieldRoute(detail.pathname), `${source} detail`).toMatchObject({ source, detail: true });
      expect(detail.searchParams.get("fields")).toBe(def.titleField);
    }
    // No text: the first records by name, with no filter.
    expect(new URL(recordPickerSearchPath("events", "  "), "https://flowbase.test").searchParams.get("where")).toBeNull();
  });

  it("keeps a pick per person, page and organizer, and only a record id", () => {
    expect(recordPickKey("u1", "dashboard.home", "event-pick")).toBe("flowbase.record-pick.u1.dashboard.home.event-pick");
    expect(isRecordId(id)).toBe(true);
    expect(isRecordId("../settings")).toBe(false);
  });
});

describe("the Content tab's option", () => {
  beforeEach(() => {
    queryClient.clear();
    vi.mocked(fetch).mockImplementation(async () => Response.json([]));
  });
  afterEach(cleanup);
  const mount = (card: CardConfig, recordSource: SourceKey | null, onChange = vi.fn()) => {
    render(
      <QueryClientProvider client={queryClient}>
        <TestAuth role="admin">
          <MemoryRouter>
            <CardContent card={card} recordSource={recordSource} onChange={onChange} />
          </MemoryRouter>
        </TestAuth>
      </QueryClientProvider>,
    );
    return onChange;
  };

  it("turns the picker on off a record page", () => {
    const onChange = mount(fields(events), null);
    screen.getByRole("checkbox", { name: "Show a record picker" }).click();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ picker: true }));
  });

  it("isn't offered on the source's own record page (AC3)", () => {
    mount(fields(events), "events");
    expect(screen.queryByRole("checkbox", { name: "Show a record picker" })).toBeNull();
  });
});

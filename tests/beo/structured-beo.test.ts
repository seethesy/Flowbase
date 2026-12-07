import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { baseBeoContent, type PublishedTemplate } from "../../shared/document-template";
import { beoSectionChanges, beoTimelineRows, buildBeoDocument, changedBeoParts, proposalChanges, resyncBeoDocument, type BeoBuildInput } from "../../shared/structured-beo";
import { structuredDocumentSchema, type RentalLine, type StructuredDocument } from "../../shared/structured-document";
import { plainText, type DocModel } from "../../src/features/documents/export/doc-model";
import { readDocx } from "../../src/features/documents/export/docx-reader";
import { writeDocxBytes } from "../../src/features/documents/export/docx-writer";
import { buildProposalModel, type RenderInput } from "../../src/features/documents/render/proposal-model";
import { renderPdf } from "../../src/features/documents/render/pdf";
import { nodeFonts, SAMPLE_VALUES } from "../fixtures/proposals/structured-sample";

// FLOW-521: a structured BEO built from a structured proposal version: the
// build mapping (AC1), the re-sync merge rules (AC2, AC3), the change log rows
// after approval (AC4) and the exported files' text (AC5). Invented values only.

const BEO_TEMPLATE: PublishedTemplate = {
  id: "5b5b0000-0000-4000-8000-000000000001",
  templateId: "5b5b0000-0000-4000-8000-000000000002",
  name: "Base default BEO",
  documentType: "beo",
  number: 1,
  content: baseBeoContent(),
};
const ids = { proposal: "5c5c0000-0000-4000-8000-000000000001", v1: "5c5c0000-0000-4000-8000-0000000000a1", v2: "5c5c0000-0000-4000-8000-0000000000a2" };
const groups = ["Appetizers", "Appetizers", "Appetizers", "Entrées", "Entrées", "Entrées", "Desserts", "Desserts"];
const proposalDoc = (change: Partial<StructuredDocument> = {}) => structuredDocumentSchema.parse({
  templateId: "5a5a0000-0000-4000-8000-000000000002",
  templateVersionId: "5a5a0000-0000-4000-8000-000000000001",
  templateVersion: 1,
  values: { ...SAMPLE_VALUES, guestCount: "45" },
  catering: {
    perGuestCents: 4_500,
    menuItems: groups.map((group, index) => ({ id: `m${index}`, name: `Synthetic dish ${index + 1}`, group })),
    customItems: [{ id: "cocoa", name: "Synthetic cocoa bar", priceCents: 25_000, details: "marshmallows" }],
  },
  staffing: [
    { id: "s1", position: "Synthetic server", hourlyRateCents: 6_000, hours: 4, count: 3 },
    { id: "s2", position: "Synthetic bartender", hourlyRateCents: 8_000, hours: 4, count: 1 },
    { id: "s3", position: "Synthetic chef", hourlyRateCents: 9_000, hours: 6, count: 1 },
  ],
  schedule: [{ id: "row1", time: "7pm", description: "Doors open" }],
  ...change,
});
const drinks = ["Mocktail Duo", "Synthetic Rail Bar", "Holiday Signature Cocktails"].map((name, index) => ({
  id: `drinks-${index}`, name, alcoholic: index > 0, lines: [`Synthetic drink ${index + 1}`], priceCents: 10_000 * (index + 1),
  packageId: null, custom: false, pricing: { mode: "single" as const, priceCents: 10_000 }, barHours: 4, lineRefs: [`custom:0`],
}));
const rental = (index: number): RentalLine => ({
  id: `rental-${index}`, itemId: null, item: `Synthetic rental ${index + 1}`, details: index === 0 ? "By the bar" : "", category: "Synthetic",
  unitPriceCents: 1_500, quantity: index + 1, source: "manual", generatedQuantity: null, associatedFrom: [],
});
const rentals = [0, 1, 2, 3, 4].map(rental);
const input = (document = proposalDoc(), version = { id: ids.v1, number: 1 }, guests = "45"): BeoBuildInput => ({
  template: BEO_TEMPLATE,
  version: { proposalId: ids.proposal, versionId: version.id, versionNumber: version.number, document },
  values: { ...SAMPLE_VALUES, guestCount: guests },
  drinks,
  rentals,
  transportation: "Synthetic Truck A",
  components: "food, drinks, staffing, rentals",
});

describe("FLOW-521 building a structured BEO", () => {
  it("fills Menu, Drinks, Staff and Setup with the proposal's items and guests from the event (AC1)", () => {
    const beo = buildBeoDocument(input());
    expect(beo.documentType).toBe("beo");
    expect(beo.templateVersionId).toBe(BEO_TEMPLATE.id);
    expect(beo.catering.menuItems).toHaveLength(8);
    expect(beo.catering.customItems.map((item) => item.name)).toEqual(["Synthetic cocoa bar"]);
    expect(beo.drinks.map((pack) => pack.name)).toEqual(["Mocktail Duo", "Synthetic Rail Bar", "Holiday Signature Cocktails"]);
    expect(beo.staffing.map((line) => line.position)).toEqual(["Synthetic server", "Synthetic bartender", "Synthetic chef"]);
    expect(beo.rentals.map((line) => line.item)).toHaveLength(5);
    expect(beo.values.guestCount).toBe("45");
    expect(beo.beo).toMatchObject({
      builtFrom: { proposalId: ids.proposal, versionId: ids.v1, versionNumber: 1 },
      overridden: [],
      timeline: [{ time: "7pm", what: "Doors open", who: "" }],
      transportation: "Synthetic Truck A",
    });
  });

  it("carries no price (FLOW-143 AC2)", () => {
    const beo = buildBeoDocument(input());
    expect(beo.catering.perGuestCents).toBeNull();
    expect([
      ...beo.catering.customItems.map((item) => item.priceCents),
      ...beo.drinks.map((pack) => pack.priceCents),
      ...beo.staffing.map((line) => line.hourlyRateCents),
      ...beo.rentals.map((line) => line.unitPriceCents),
    ].every((cents) => cents === 0)).toBe(true);
    expect(beo.drinks.every((pack) => pack.pricing === null)).toBe(true);
  });
});

describe("FLOW-521 re-sync from a newer proposal version", () => {
  const v2Doc = proposalDoc({
    values: { ...SAMPLE_VALUES, guestCount: "55" },
    catering: { ...proposalDoc().catering, menuItems: [...proposalDoc().catering.menuItems, { id: "m9", recipeId: null, name: "Synthetic dish 9", group: "Desserts" }] },
  });

  it("names what changed: guests and menu (AC3)", () => {
    const changes = proposalChanges(proposalDoc(), v2Doc);
    expect(changes.map((one) => one.key)).toEqual(["guests", "menu"]);
    expect(changes[0]).toMatchObject({ from: "45", to: "55" });
  });

  it("updates guests and the menu, keeping the timeline and custom sections (AC3)", () => {
    const built = buildBeoDocument(input());
    const edited: StructuredDocument = {
      ...built,
      customSections: [{ id: "c1", title: "Synthetic parking note", content: { type: "doc", content: [] }, lines: [] }],
      beo: { ...built.beo!, timeline: [...built.beo!.timeline, { id: "row2", time: "8pm", what: "Dinner", who: "Synthetic captain" }], kitchenNotes: { Desserts: "Plate at 9pm" } },
    };
    const next = resyncBeoDocument(edited, { ...input(v2Doc, { id: ids.v2, number: 2 }, "55") });
    expect(next.values.guestCount).toBe("55");
    expect(next.catering.menuItems).toHaveLength(9);
    expect(next.beo?.builtFrom).toMatchObject({ versionId: ids.v2, versionNumber: 2 });
    expect(next.beo?.timeline.map((row) => row.what)).toEqual(["Doors open", "Dinner"]);
    expect(next.beo?.kitchenNotes).toEqual({ Desserts: "Plate at 9pm" });
    expect(next.customSections.map((one) => one.title)).toEqual(["Synthetic parking note"]);
  });

  it("keeps an overridden Drinks section and its edited line (AC2)", () => {
    const built = buildBeoDocument(input());
    const overridden: StructuredDocument = {
      ...built,
      drinks: built.drinks.map((pack, index) => (index === 0 ? { ...pack, lines: ["Synthetic edited lemonade"] } : pack)),
      beo: { ...built.beo!, overridden: ["drinks"] },
    };
    const next = resyncBeoDocument(overridden, { ...input(v2Doc, { id: ids.v2, number: 2 }), drinks: drinks.slice(0, 1) });
    expect(next.drinks).toHaveLength(3);
    expect(next.drinks[0].lines).toEqual(["Synthetic edited lemonade"]);
    // Not overridden: Staff follows the proposal.
    const notOverridden = resyncBeoDocument(built, { ...input(v2Doc, { id: ids.v2, number: 2 }), drinks: drinks.slice(0, 1) });
    expect(notOverridden.drinks.map((pack) => pack.name)).toEqual(["Mocktail Duo"]);
  });
});

describe("FLOW-521 changes since approval", () => {
  it("lists a timeline edit as a Timeline change (AC4)", () => {
    const before = buildBeoDocument(input());
    const after: StructuredDocument = { ...before, beo: { ...before.beo!, timeline: [{ id: "row1", time: "7:30pm", what: "Doors open", who: "" }] } };
    const changes = beoSectionChanges(before, after);
    expect(changes.map((one) => [one.key, one.label, one.section])).toEqual([["structured.timeline", "Timeline", "timeline"]]);
    expect(changes[0]).toMatchObject({ from: "7pm, Doors open", to: "7:30pm, Doors open" });
    expect(beoSectionChanges(before, before)).toEqual([]);
    expect([...changedBeoParts(["structured.timeline", "drinks"])]).toEqual(["timeline"]);
  });
});

describe("FLOW-521 BEO output", () => {
  const beo = (): StructuredDocument => {
    const built = buildBeoDocument(input());
    return {
      ...built,
      customSections: [{ id: "c1", title: "Synthetic parking note", content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Use the side gate." }] }] }, lines: [{ id: "l1", name: "Ignored", amountCents: 500 }] },
      ],
      beo: { ...built.beo!, kitchenNotes: { Entrées: "Sauce on the side" } },
    };
  };
  const renderInput = (changed?: Set<string>): RenderInput => ({
    template: BEO_TEMPLATE, document: beo(), values: { ...SAMPLE_VALUES, guestCount: "45" }, title: SAMPLE_VALUES.eventTitle, guestCount: 45, images: {}, changedParts: changed,
  });
  const allText = (model: DocModel) => model.body.map((block) => (block.kind === "paragraph" ? plainText([block]) : block.kind === "table" ? block.rows.map((row) => row.cells.map((one) => plainText(one.blocks)).join(" | ")).join("\n") : "")).join("\n");
  const every = [
    "EVENT SUMMARY", "Synthetic Truck A", "food, drinks, staffing, rentals",
    "MENU FOR 45 GUESTS", "Synthetic dish 1", "Synthetic dish 8", "Sauce on the side", "Synthetic cocoa bar",
    "DRINKS", "Holiday Signature Cocktails", "Synthetic drink 3",
    "STAFF", "Synthetic bartender",
    "TIMELINE", "Doors open",
    "SETUP / DECOR", "Synthetic rental 5", "By the bar",
    "SYNTHETIC PARKING NOTE", "Use the side gate.",
  ];

  it("prints every section and never a price", () => {
    const text = allText(buildProposalModel(renderInput()));
    for (const expected of every) expect(text).toContain(expected);
    expect(text).not.toMatch(/\$\d/);
  });

  it("marks a part changed since approval on its heading", () => {
    const text = allText(buildProposalModel(renderInput(new Set(["timeline"]))));
    expect(text).toContain("TIMELINE · CHANGED SINCE APPROVAL");
    expect(text).not.toContain("STAFF · CHANGED SINCE APPROVAL");
  });

  it("exports PDF and Word files whose text has every section's content (AC5)", async () => {
    const model = buildProposalModel(renderInput());
    const { bytes } = await renderPdf(model, nodeFonts);
    const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    let fromPdf = "";
    for (let number = 1; number <= pdf.numPages; number++)
      fromPdf += (await (await pdf.getPage(number)).getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join("");
    const squash = (value: string) => value.replace(/\s+/g, "");
    for (const expected of every) expect(squash(fromPdf)).toContain(squash(expected));
    const { model: read } = await readDocx(await writeDocxBytes(model));
    const fromWord = allText(read);
    for (const expected of every) expect(fromWord).toContain(expected);
  });
});

describe("FLOW-615 the BEO's timeline is the event's", () => {
  const entry = (id: string, startTime: string, activity: string, notes = "", who: { type: "role"; label: string } | null = null) => ({ id, startTime, activity, notes, who });
  it("lists the event's entries in order: time, what happens, who with notes; another day carries its date", () => {
    expect(beoTimelineRows([
      { date: "2026-12-04", isEventDay: false, entries: [entry("a", "15:00", "Synthetic load-in")] },
      { date: "2026-12-05", isEventDay: true, entries: [entry("b", "13:30", "Synthetic crew arrives", "Truck B", { type: "role", label: "Captain" }), entry("c", "18:30", "Synthetic dinner")] },
    ])).toEqual([
      { id: "a", time: "Dec 4, 2026, 3:00 PM", what: "Synthetic load-in", who: "" },
      { id: "b", time: "1:30 PM", what: "Synthetic crew arrives", who: "Captain · Truck B" },
      { id: "c", time: "6:30 PM", what: "Synthetic dinner", who: "" },
    ]);
  });
});

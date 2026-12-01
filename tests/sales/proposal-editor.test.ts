import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { readDocx } from "../../src/features/documents/export/docx-reader";
import { writeDocxBytes } from "../../src/features/documents/export/docx-writer";
import { plainText, type DocBlock, type DocModel } from "../../src/features/documents/export/doc-model";
import { documentExtensions, headerExtensions } from "../../src/features/sales/proposal-editor/extensions";
import { modelToTiptap, tiptapToModel, tiptapToParagraphs } from "../../src/features/sales/proposal-editor/tiptap-doc";
import { clearDraft, draftKey, readDraft, writeDraft } from "../../src/features/sales/proposal-editor/local-draft";
import { syntheticProposalTemplate, TEMPLATE_MENU_LINE } from "../fixtures/proposals/synthetic-proposal-template";

// FLOW-401: the document opens in the editor and comes back out unchanged in
// structure; edits made in the editor reach the saved .docx; the local draft.

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
  localStorage.clear();
});
// Through a real editor, so the schema accepts what the converter makes.
const open = (blocks: DocBlock[], header = false) => {
  const editor = new Editor({ extensions: header ? headerExtensions : documentExtensions, content: modelToTiptap(blocks) });
  editors.push(editor);
  return editor;
};
const shape = (blocks: DocBlock[]) => blocks.map((block) =>
  block.kind === "paragraph"
    ? { p: plainText([block]), heading: block.heading, list: block.list, align: block.align,
        styles: block.content.map((part) => (part.kind === "text" ? [part.bold, part.italic, part.underline, part.size, part.color] : part.kind)) }
    : block.kind === "table"
      ? { borders: block.borders, cells: block.rows.map((row) => row.cells.map((cell) => [plainText(cell.blocks), cell.colSpan ?? 1, cell.rowSpan ?? 1])) }
      : "pageBreak");

describe("FLOW-401 editor document", () => {
  it("opens the template and gives back the same structure", async () => {
    const { model } = await readDocx(syntheticProposalTemplate());
    const body = open(model.body);
    expect(shape(tiptapToModel(body.getJSON()))).toEqual(shape(model.body));
    const header = open(model.header, true);
    const back = tiptapToParagraphs(header.getJSON());
    expect(back[0].content[0]).toMatchObject({ kind: "image", type: "png", width: 200, height: 100 });
    expect(Array.from((back[0].content[0] as { data: Uint8Array }).data)).toEqual(Array.from((model.header[0].content[0] as { data: Uint8Array }).data));
  });

  it("keeps nested lists and their levels", () => {
    const blocks: DocBlock[] = [
      { kind: "paragraph", list: { type: "bullet", level: 0 }, content: [{ kind: "text", text: "Food" }] },
      { kind: "paragraph", list: { type: "bullet", level: 1 }, content: [{ kind: "text", text: "Mains" }] },
      { kind: "paragraph", list: { type: "bullet", level: 0 }, content: [{ kind: "text", text: "Drinks" }] },
      { kind: "paragraph", content: [{ kind: "text", text: "Then" }] },
      { kind: "paragraph", list: { type: "number", level: 0 }, content: [{ kind: "text", text: "Sign" }] },
    ];
    expect(shape(tiptapToModel(open(blocks).getJSON()))).toEqual(shape(blocks));
  });

  it("saves an edit made in the editor: a price and a menu line (AC1)", async () => {
    const { model } = await readDocx(syntheticProposalTemplate());
    const editor = open(model.body);
    // Replace the menu line's text as a person would, by selecting and typing.
    let from = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === TEMPLATE_MENU_LINE) from = pos;
    });
    expect(from).toBeGreaterThan(0);
    editor.chain().setTextSelection({ from, to: from + TEMPLATE_MENU_LINE.length }).insertContent("Sample lemon salmon").run();
    let price = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === "$650.00") price = pos;
    });
    editor.chain().setTextSelection({ from: price, to: price + 7 }).insertContent("$700.00").run();

    const saved: DocModel = { header: model.header, footer: model.footer, body: tiptapToModel(editor.getJSON()) };
    const { model: reopened } = await readDocx(await writeDocxBytes(saved));
    const text = plainText(reopened.body);
    expect(text).toContain("Sample lemon salmon");
    expect(text).toContain("$700.00");
    expect(text).not.toContain(TEMPLATE_MENU_LINE);
    // Tables, merges, header picture and footer are intact.
    expect(shape(reopened.body)).toEqual(shape(saved.body));
    expect(reopened.header[0].content[0]).toMatchObject({ kind: "image" });
    expect(plainText(reopened.footer)).toBe("sample-catering.example · 555-0100");
  });

  it("keeps a local draft per user, proposal and version (AC3)", () => {
    const key = draftKey("u1", "p1", "v1");
    expect(readDraft(key)).toBeNull();
    const doc = { type: "doc", content: [{ type: "paragraph" }] };
    expect(writeDraft(key, { body: doc, header: doc, footer: doc }, new Date("2026-12-01T15:00:00Z"))).toBe(true);
    expect(readDraft(key)).toEqual({ body: doc, header: doc, footer: doc, savedAt: "2026-12-01T15:00:00.000Z" });
    expect(readDraft(draftKey("u1", "p1", "v2"))).toBeNull();
    clearDraft(key);
    expect(readDraft(key)).toBeNull();
    localStorage.setItem(key, "{not json");
    expect(readDraft(key)).toBeNull();
  });
});

// FLOW-402: the one document model behind every Word export (proposals saved from
// the editor, FLOW-401; BEOs). The .docx reader turns a Word file into it, the
// writer turns it back into one, the BEO maps its data into it, and the proposal
// editor converts it to and from its own document. Sizes are in points, colours
// are six-digit hex without "#", image sizes are in CSS pixels.

export type DocRun = {
  kind: "text";
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  size?: number;
  color?: string;
};
export type DocLineBreak = { kind: "lineBreak" };
export type DocImageType = "png" | "jpg" | "gif" | "bmp";
export type DocImage = {
  kind: "image";
  data: Uint8Array;
  type: DocImageType;
  width: number;
  height: number;
  alt?: string;
};
export type DocInline = DocRun | DocLineBreak | DocImage;

export type DocAlign = "left" | "center" | "right" | "justify";
export type DocParagraph = {
  kind: "paragraph";
  heading?: 1 | 2 | 3 | 4 | 5 | 6;
  align?: DocAlign;
  // A list item: its kind and nesting level (0 = top).
  list?: { type: "bullet" | "number"; level: number };
  content: DocInline[];
};
// Merged cells as in HTML: a cell spans columns and rows, and the cells it covers
// are left out of the rows below and beside it.
export type DocCell = { blocks: DocParagraph[]; colSpan?: number; rowSpan?: number; header?: boolean };
export type DocTable = { kind: "table"; borders: boolean; rows: { cells: DocCell[] }[] };
export type DocPageBreak = { kind: "pageBreak" };
export type DocBlock = DocParagraph | DocTable | DocPageBreak;

export type DocModel = {
  header: DocParagraph[];
  footer: DocParagraph[];
  body: DocBlock[];
};

export const text = (value: string, style: Omit<DocRun, "kind" | "text"> = {}): DocRun => ({ kind: "text", text: value, ...style });
export const paragraph = (content: DocInline[] | string, options: Omit<DocParagraph, "kind" | "content"> = {}): DocParagraph => ({
  kind: "paragraph",
  ...options,
  content: typeof content === "string" ? (content ? [text(content)] : []) : content,
});
export const heading = (value: string, level: 1 | 2 | 3 = 2) => paragraph(value, { heading: level });
export const cell = (value: string | DocParagraph[], options: Omit<DocCell, "blocks"> = {}): DocCell => ({
  blocks: typeof value === "string" ? value.split("\n").map((line) => paragraph(line)) : value,
  ...options,
});
export const table = (rows: (string | DocCell)[][], options: { header?: boolean; borders?: boolean } = {}): DocTable => ({
  kind: "table",
  borders: options.borders ?? true,
  rows: rows.map((row, index) => ({
    cells: row.map((value) => {
      const made = typeof value === "string" ? cell(value) : value;
      return options.header && index === 0 ? { ...made, header: true } : made;
    }),
  })),
});

// The plain text of a block, for tests and summaries.
export const plainText = (blocks: DocBlock[]): string =>
  blocks
    .map((block) =>
      block.kind === "paragraph"
        ? block.content.map((inline) => (inline.kind === "text" ? inline.text : inline.kind === "lineBreak" ? "\n" : "")).join("")
        : block.kind === "table"
          ? block.rows.map((row) => row.cells.map((one) => plainText(one.blocks)).join(" | ")).join("\n")
          : "\f",
    )
    .join("\n");

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from "docx";
import type { DocBlock, DocCell, DocInline, DocModel, DocParagraph, DocTable } from "./doc-model";

// FLOW-402: the .docx writer (the `docx` library, in the browser). US Letter with
// one-inch margins; content width 6.5 in = 9360 twips. FLOW-401 saves edits
// through it.
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const CONTENT_TWIPS = 9360;
// Images wider than the text column are scaled down to fit it.
const CONTENT_PX = 624;

const headings = [
  HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6,
] as const;
const alignments = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
} as const;

function inline(part: DocInline): ParagraphChild {
  if (part.kind === "lineBreak") return new TextRun({ text: "", break: 1 });
  if (part.kind === "image") {
    const scale = part.width > CONTENT_PX ? CONTENT_PX / part.width : 1;
    return new ImageRun({
      type: part.type,
      data: part.data,
      transformation: { width: Math.max(1, Math.round(part.width * scale)), height: Math.max(1, Math.round(part.height * scale)) },
      altText: part.alt ? { name: part.alt, description: part.alt, title: part.alt } : undefined,
    });
  }
  return new TextRun({
    text: part.text,
    bold: part.bold || undefined,
    italics: part.italic || undefined,
    underline: part.underline ? {} : undefined,
    size: part.size ? Math.round(part.size * 2) : undefined,
    color: part.color || undefined,
  });
}

// Each run of numbered items restarts at 1 (a new numbering instance).
type Numbering = { instance: number; open: boolean };
function writeParagraph(block: DocParagraph, numbering: Numbering) {
  if (!block.list || block.list.type !== "number") numbering.open = false;
  else if (!numbering.open) {
    numbering.instance += 1;
    numbering.open = true;
  }
  return new Paragraph({
    heading: block.heading ? headings[block.heading - 1] : undefined,
    alignment: block.align ? alignments[block.align] : undefined,
    numbering: block.list
      ? {
          reference: block.list.type === "bullet" ? "flowbase-bullets" : "flowbase-numbers",
          level: Math.min(8, block.list.level),
          ...(block.list.type === "number" && { instance: numbering.instance }),
        }
      : undefined,
    children: block.content.map(inline),
  });
}

const noBorder = { style: BorderStyle.NONE, size: 0, color: "auto" };
const line = { style: BorderStyle.SINGLE, size: 4, color: "999999" };
const borders = (on: boolean) => {
  const side = on ? line : noBorder;
  return { top: side, bottom: side, left: side, right: side, insideHorizontal: side, insideVertical: side };
};

// The table's grid: the widest row, counting spans and the cells covered from above.
export function gridColumns(rows: DocTable["rows"]) {
  const covered = new Map<number, number>();
  let widest = 1;
  rows.forEach((row, index) => {
    let columns = covered.get(index) ?? 0;
    for (const one of row.cells) {
      const span = one.colSpan ?? 1;
      columns += span;
      for (let below = 1; below < (one.rowSpan ?? 1); below++)
        covered.set(index + below, (covered.get(index + below) ?? 0) + span);
    }
    widest = Math.max(widest, columns);
  });
  return widest;
}

function writeTable(block: DocTable, numbering: Numbering) {
  const columns = gridColumns(block.rows);
  const width = Math.floor(CONTENT_TWIPS / columns);
  const writeCell = (one: DocCell) =>
    new TableCell({
      columnSpan: one.colSpan && one.colSpan > 1 ? one.colSpan : undefined,
      rowSpan: one.rowSpan && one.rowSpan > 1 ? one.rowSpan : undefined,
      width: { size: width * (one.colSpan ?? 1), type: WidthType.DXA },
      borders: block.borders ? undefined : { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
      // A cell needs at least one paragraph.
      children: (one.blocks.length ? one.blocks : [{ kind: "paragraph", content: [] } as DocParagraph]).map((inner) =>
        writeParagraph(one.header ? { ...inner, content: inner.content.map((part) => (part.kind === "text" ? { ...part, bold: true } : part)) } : inner, numbering),
      ),
    });
  return new Table({
    width: { size: CONTENT_TWIPS, type: WidthType.DXA },
    columnWidths: Array.from({ length: columns }, () => width),
    borders: borders(block.borders),
    rows: block.rows.map((row) => new TableRow({
      tableHeader: row.cells.every((one) => one.header) || undefined,
      children: row.cells.map(writeCell),
    })),
  });
}

function writeBlocks(blocks: DocBlock[]) {
  const numbering: Numbering = { instance: 0, open: false };
  return blocks.map((block) =>
    block.kind === "paragraph"
      ? writeParagraph(block, numbering)
      : block.kind === "table"
        ? writeTable(block, numbering)
        : new Paragraph({ children: [new PageBreak()] }),
  );
}

const listLevels = (format: "bullet" | "number") =>
  Array.from({ length: 9 }, (_, level) => ({
    level,
    format: format === "bullet" ? LevelFormat.BULLET : [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
    text: format === "bullet" ? ["•", "◦", "▪"][level % 3] : `%${level + 1}.`,
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));

export function buildDocx(model: DocModel) {
  return new Document({
    creator: "Flowbase",
    numbering: {
      config: [
        { reference: "flowbase-bullets", levels: listLevels("bullet") },
        { reference: "flowbase-numbers", levels: listLevels("number") },
      ],
    },
    sections: [{
      properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
      headers: model.header.length ? { default: new Header({ children: writeBlocks(model.header) as Paragraph[] }) } : undefined,
      footers: model.footer.length ? { default: new Footer({ children: writeBlocks(model.footer) as Paragraph[] }) } : undefined,
      // Word needs at least one paragraph in the body.
      children: model.body.length ? writeBlocks(model.body) : [new Paragraph({ children: [] })],
    }],
  });
}

export async function writeDocx(model: DocModel): Promise<Blob> {
  const blob = await Packer.toBlob(buildDocx(model));
  return blob.type === DOCX_MIME ? blob : new Blob([blob], { type: DOCX_MIME });
}

// Bytes, for tests and Node.
export const writeDocxBytes = async (model: DocModel) => new Uint8Array(await Packer.toBuffer(buildDocx(model)));

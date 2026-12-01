import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fillPlaceholders, type DraftValues } from "../../../shared/proposal-drafts";

// Fills a Word template's [placeholders] (FLOW-376's generator, FLOW-377). Runs
// in the Worker, so drafts are made without a browser (FLOW-376 Q1, option A).
// Word splits text into runs, so a placeholder can span several <w:t> elements:
// each paragraph's text is filled as a whole, written into its first text run,
// and its other text runs are emptied. Everything else in the file is kept.

const PARAGRAPH = /<w:p[\s>][\s\S]*?<\/w:p>/g;
const TEXT_RUN = /<w:t(\s[^>]*)?>([^<]*)<\/w:t>/g;
// The document body, headers and footers.
const PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/;

const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const encode = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function fillWordXml(xml: string, values: DraftValues) {
  const unfilled: string[] = [];
  const filled = xml.replace(PARAGRAPH, (paragraph) => {
    const runs = [...paragraph.matchAll(TEXT_RUN)];
    if (!runs.length) return paragraph;
    const text = runs.map((run) => decode(run[2])).join("");
    if (!text.includes("[")) return paragraph;
    const result = fillPlaceholders(text, values);
    unfilled.push(...result.unfilled);
    if (result.text === text) return paragraph;
    let index = 0;
    return paragraph.replace(TEXT_RUN, () =>
      index++ === 0 ? `<w:t xml:space="preserve">${encode(result.text)}</w:t>` : "<w:t></w:t>",
    );
  });
  return { xml: filled, unfilled };
}

export function fillDocxTemplate(template: Uint8Array, values: DraftValues) {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(template);
  } catch {
    throw new Error("The proposal template is not a Word (.docx) file.");
  }
  if (!entries["word/document.xml"]) throw new Error("The proposal template has no document body.");
  const unfilled: string[] = [];
  const out: Record<string, Uint8Array> = {};
  for (const [name, bytes] of Object.entries(entries)) {
    if (!PARTS.test(name)) {
      out[name] = bytes;
      continue;
    }
    const result = fillWordXml(strFromU8(bytes), values);
    unfilled.push(...result.unfilled);
    out[name] = strToU8(result.xml);
  }
  return { bytes: zipSync(out), unfilled: [...new Set(unfilled)] };
}

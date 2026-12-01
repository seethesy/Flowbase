import { fetchFile, saveBlob } from "./download";
import { proposalFileName, type ExportFormat } from "./file-names";
import { docxToPdf } from "./html-pdf";

// FLOW-402: a proposal version as Word or PDF. Word is the stored .docx; PDF is
// the stored PDF when the version has one, otherwise the .docx laid out and drawn
// in the browser. The only request is the stored file's signed link.
export type ProposalExportSource = {
  eventTitle: string;
  version: number | null;
  docx: { url: string };
  pdf: { url: string } | null;
};

export async function proposalExport(source: ProposalExportSource, format: ExportFormat) {
  const fileName = proposalFileName(source.eventTitle, source.version, format);
  if (format === "docx") return { blob: await fetchFile(source.docx.url), fileName };
  if (source.pdf) return { blob: await fetchFile(source.pdf.url), fileName };
  return { blob: await docxToPdf(await fetchFile(source.docx.url)), fileName };
}

export async function downloadProposal(source: ProposalExportSource, format: ExportFormat) {
  const { blob, fileName } = await proposalExport(source, format);
  saveBlob(blob, fileName);
  return fileName;
}

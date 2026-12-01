import {
  checkProposalFiles,
  DOCX_TYPE,
  proposalDetailSchema,
  proposalLibraryFileSchema,
  proposalSchema,
  proposalTemplateStatusSchema,
  proposalUploadTicketSchema,
  type ProposalCreateInput,
  type ProposalInput,
  type ProposalStageChangeInput,
  type ProposalUploadInput,
  type ProposalSentInput,
} from "../../shared/proposals";
import { at, query, request } from "./core";
import { beoViewSchema } from "../../shared/beo";
import { proposalCatalogSchema, proposalMappingSchema, type ProposalMapping } from "../../shared/proposal-mapping";
import { contractSchema, addendumSchema, openAddendumSchema, type RecordContractInput } from "../../shared/contracts";

// Proposals (FLOW-122) and their versions (FLOW-123).
export const proposalsApi = {
  list: (eventId: string) =>
    request(proposalSchema.array(), `/api/proposals${query({ eventId })}`),
  get: (id: string) => request(proposalDetailSchema, at("proposals", id)),
  files: () => request(proposalLibraryFileSchema.array(), "/api/proposals/files"),
  // FLOW-376 AC4: whether the Admin has uploaded a proposal template.
  templateStatus: () => request(proposalTemplateStatusSchema, "/api/proposals/template"),
  mapping: (id: string) => request(proposalMappingSchema.nullable(), at("proposals", id, "mapping")),
  previousMapping: (id: string) => request(proposalMappingSchema.nullable(), at("proposals", id, "previous-mapping")),
  catalog: (id: string) => request(proposalCatalogSchema, at("proposals", id, "catalog")),
  saveMapping: (id: string, input: ProposalMapping) => request(proposalMappingSchema, at("proposals", id, "mapping"), "PUT", input),
  // FLOW-337: the event's BEO from this proposal (Closing or Closed).
  generateBeo: (id: string) => request(beoViewSchema, at("proposals", id, "beo"), "POST", {}),
  submit: (id: string) => request(proposalDetailSchema, at("proposals", id, "submit"), "POST", {}),
  recordSent: (id: string, input: ProposalSentInput) => request(proposalDetailSchema, at("proposals", id, "sent"), "POST", input),
  contracts: (eventId: string) => request(contractSchema.array(), `/api/proposals/event/${encodeURIComponent(eventId)}/contracts`),
  recordContract: (id: string, input: RecordContractInput) => request(contractSchema, at("proposals", id, "contracts"), "POST", input),
  addendums: (eventId: string) => request(addendumSchema.array(), `/api/proposals/event/${encodeURIComponent(eventId)}/addendums`),
  openAddendums: () => request(openAddendumSchema.array(), "/api/proposals/addendums/open"),
  recordAddendum: (eventId: string, input: { proposalVersionId: string; changeIds: string[]; sentAt: string }) =>
    request(addendumSchema, `/api/proposals/event/${encodeURIComponent(eventId)}/addendums`, "POST", input),
  signAddendum: (eventId: string, id: string, signedAt: string) =>
    request(addendumSchema, `/api/proposals/event/${encodeURIComponent(eventId)}/addendums/${encodeURIComponent(id)}/sign`, "POST", { signedAt }),
  create: (input: ProposalCreateInput) =>
    request(proposalDetailSchema, "/api/proposals", "POST", input),
  update: (id: string, input: ProposalInput) =>
    request(proposalDetailSchema, at("proposals", id), "PUT", input),
  changeStage: (id: string, input: ProposalStageChangeInput) =>
    request(proposalDetailSchema, at("proposals", id, "stage"), "POST", input),
  startUpload: (id: string, input: ProposalUploadInput) =>
    request(
      proposalUploadTicketSchema,
      at("proposals", id, "versions"),
      "POST",
      input,
    ),
  completeUpload: (id: string, versionId: string) =>
    request(
      proposalDetailSchema,
      `${at("proposals", id, "versions")}/${encodeURIComponent(versionId)}/complete`,
      "POST",
      {},
    ),
};

// Checks the picked files, uploads the .docx and the optional PDF straight to R2
// with their signed URLs, then completes the version.
export async function uploadProposalVersion(id: string, files: File[]) {
  const problem = checkProposalFiles(files);
  if (problem) throw new Error(problem);
  const docx = files.find((file) => file.type === DOCX_TYPE)!;
  const pdf = files.find((file) => file !== docx);
  const describe = (file: File) => ({
    fileName: file.name,
    contentType: file.type,
    size: file.size,
  });
  const ticket = await proposalsApi.startUpload(id, {
    docx: describe(docx),
    ...(pdf && { pdf: describe(pdf) }),
  });
  for (const upload of ticket.uploads) {
    const response = await fetch(upload.url, {
      method: "PUT",
      headers: upload.headers,
      body: upload.name === "docx" ? docx : pdf,
    });
    if (!response.ok)
      throw new Error(`The upload failed (${response.status}). Please retry.`);
  }
  return proposalsApi.completeUpload(id, ticket.versionId);
}

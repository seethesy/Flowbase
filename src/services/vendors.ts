import {
  vendorDetailSchema,
  vendorSchema,
  type VendorInput,
} from "../../shared/vendors";
import { at, query, request, requestPage } from "./core";

// Vendor and distributor directory (FLOW-84).
export const vendorsApi = {
  list: (
    // FLOW-586: any of these types.
    // FLOW-791: marketingStatus narrows Marketing › Partners.
    filter: { archived?: boolean; search?: string; type?: string[]; marketingStatus?: string[]; tableWhere?: string } = {},
    cursor?: string,
  ) => requestPage(vendorSchema, `/api/vendors${query({ ...filter, cursor })}`),
  get: (id: string) => request(vendorDetailSchema, at("vendors", id)),
  create: (input: VendorInput) =>
    request(vendorDetailSchema, "/api/vendors", "POST", input),
  update: (id: string, input: VendorInput) =>
    request(vendorDetailSchema, at("vendors", id), "PUT", input),
  setArchived: (id: string, archived: boolean) =>
    request(
      vendorDetailSchema,
      at("vendors", id, archived ? "archive" : "restore"),
      "POST",
      {},
    ),
};

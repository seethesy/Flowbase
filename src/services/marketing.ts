import { z } from "zod";
import {
  canvaDesignListSchema,
  canvaDesignSchema,
  socialLinksSchema,
  type CanvaDesignInput,
  type CanvaDesignPatch,
  type DesignTab,
  type SocialLinksInput,
} from "../../shared/marketing";
import { request } from "./core";

// Marketing's social links (FLOW-780) and Canva designs (FLOW-781).
export const marketingApi = {
  socials: () => request(socialLinksSchema, "/api/marketing/socials"),
  saveSocials: (input: SocialLinksInput) => request(socialLinksSchema, "/api/marketing/socials", "PUT", input),
  designs: (filter: { tab: DesignTab } | { eventId: string }) =>
    request(
      canvaDesignListSchema,
      `/api/marketing/designs?${"tab" in filter ? `tab=${filter.tab}` : `eventId=${encodeURIComponent(filter.eventId)}`}`,
    ),
  createDesign: (input: CanvaDesignInput) => request(canvaDesignSchema, "/api/marketing/designs", "POST", input),
  updateDesign: (id: string, patch: CanvaDesignPatch) =>
    request(canvaDesignSchema, `/api/marketing/designs/${encodeURIComponent(id)}`, "PATCH", patch),
  removeDesign: (id: string) =>
    request(z.object({ id: z.string() }), `/api/marketing/designs/${encodeURIComponent(id)}/archive`, "POST"),
  restoreDesign: (id: string) =>
    request(z.object({ id: z.string() }), `/api/marketing/designs/${encodeURIComponent(id)}/restore`, "POST"),
};

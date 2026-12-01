import {
  kitchenLineResultSchema,
  kitchenOverviewSchema,
  type KitchenLineInput,
} from "../../shared/kitchen-overview";
import { at, request } from "./core";

// Kitchen › Overview (FLOW-293, FLOW-404): the next 14 days' menu items, who
// works on each, its progress and notes.
export const kitchenApi = {
  overview: () => request(kitchenOverviewSchema, "/api/kitchen/overview"),
  updateLine: (lineId: string, input: KitchenLineInput) =>
    request(kitchenLineResultSchema, at("kitchen/lines", lineId), "PATCH", input),
};

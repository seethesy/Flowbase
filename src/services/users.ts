import { roleLabelOf } from "../../shared/access";

// A role's name: its stored label (FLOW-393), so a renamed or custom role shows
// as the Admin named it.
export const roleLabel = (role: string) => roleLabelOf(role);

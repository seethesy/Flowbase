import { and, eq, inArray, isNull } from "drizzle-orm";
import { salespersonRoleKeys } from "../../../shared/role-permissions";
import { users } from "../../db/schema";

// Who may be picked as a client's, lead's or event's Salesperson (FLOW-688):
// active people with an account whose role's Leads or Events level lets it own
// them (salespersonRoleKeys), not a fixed list of roles.
export const salespersonUsers = () =>
  and(inArray(users.role, salespersonRoleKeys()), eq(users.hasAccount, true),
    eq(users.status, "active"), isNull(users.archivedAt));

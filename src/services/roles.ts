import { roleHolderSchema, roleInfoSchema, type RoleInfo } from "../../shared/access";
import { request } from "./core";

const path = (key: string) => `/api/roles/${encodeURIComponent(key)}`;
export const rolesApi = {
  list: () => request(roleInfoSchema.array(), "/api/roles"),
  holders: () => request(roleHolderSchema.array(), "/api/roles/holders"),
  create: (input: { key: string; label: string; basedOn: RoleInfo["basedOn"] }) =>
    request(roleInfoSchema, "/api/roles", "POST", input),
  rename: (key: string, label: string) => request(roleInfoSchema, path(key), "PATCH", { label }),
  archive: (key: string) => request(roleInfoSchema, `${path(key)}/archive`, "POST", {}),
  reassignAndArchive: (key: string, targetRole: string) =>
    request(roleInfoSchema, `${path(key)}/reassign-and-archive`, "POST", { targetRole }),
  restore: (key: string) => request(roleInfoSchema, `${path(key)}/restore`, "POST", {}),
};

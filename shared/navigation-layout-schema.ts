import { z } from "zod";
import { NAV_LAYOUT_VERSION, type NavLayoutDoc } from "./navigation-layout";

// What GET/PUT /api/permissions/navigation-layout carry (FLOW-405) and the
// checks a save must pass. Kept apart from navigation-layout.ts so the
// browser's first load doesn't build them.

const slugId = z.string().max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use an id such as vendors-notes.");
const removal = z.object({ at: z.string().datetime(), by: z.string().min(1).max(200) }).strict();
const tab = z
  .object({ id: slugId, name: z.string().trim().min(1).max(60).optional(), custom: z.literal(true).optional(), removed: removal.optional() })
  .strict();
export const navLayoutSchema: z.ZodType<NavLayoutDoc> = z
  .object({
    version: z.literal(NAV_LAYOUT_VERSION),
    groups: z.array(tab.extend({ tabs: z.array(tab).max(40) }).strict()).max(30),
  })
  .strict() as unknown as z.ZodType<NavLayoutDoc>;

// Why a document can't be saved, or null. `known` is every built-in heading
// and tab key ("sales", "sales.venues"). Built-ins must exist; custom ids must
// not collide with them or each other; a custom entry has a name; a heading
// keeps at least one tab that isn't removed, and at least one heading stays.
export function navLayoutProblem(doc: NavLayoutDoc, known: ReadonlySet<string>): string | null {
  const groupIds = new Set<string>();
  for (const group of doc.groups) {
    if (groupIds.has(group.id)) return `The heading "${group.id}" is listed twice.`;
    groupIds.add(group.id);
    if (group.custom) {
      if (known.has(group.id)) return `"${group.id}" is already a heading.`;
      if (!group.name) return "A new heading needs a name.";
    } else if (!known.has(group.id)) return `There is no heading "${group.id}".`;
    const tabIds = new Set<string>();
    for (const tab of group.tabs) {
      if (tabIds.has(tab.id)) return `The tab "${group.id}.${tab.id}" is listed twice.`;
      tabIds.add(tab.id);
      const key = `${group.id}.${tab.id}`;
      if (tab.custom) {
        if (known.has(key)) return `"${key}" is already a tab.`;
        if (!tab.name) return "A new tab needs a name.";
      } else if (group.custom || !known.has(key)) return `There is no tab "${key}".`;
    }
    if (!group.removed && group.custom && !group.tabs.some((tab) => !tab.removed)) return `${group.name ?? group.id} needs at least one tab.`;
  }
  return null;
}

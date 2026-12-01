import type { LayoutDoc } from "./layout";

export function roleKeyFromLabel(label: string, used: readonly string[]): string {
  const base = label.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  if (!base) throw new Error("Use letters or numbers in the role name.");
  const stem = base.length < 2 ? `role_${base}` : base;
  let key = stem;
  let suffix = 2;
  while (used.includes(key)) key = `${stem}_${suffix++}`;
  return key;
}

export function copyRoleCardVisibility(doc: LayoutDoc, basedOn: string, key: string): LayoutDoc {
  return { ...doc, blocks: doc.blocks.map((block) => {
    if (block.kind === "text" || !block.visibleTo?.includes(basedOn)) return block;
    return { ...block, visibleTo: [...block.visibleTo, key] };
  }) };
}

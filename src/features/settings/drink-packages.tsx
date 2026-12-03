import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button, FormField, Section } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { T, useCopy } from "../../app/copy";
import { useResource } from "../../app/useResource";
import {
  drinkAmountLabels,
  drinkAmountTypes,
  drinkPackageInputSchema,
  MAX_BACKUPS,
  type DrinkAmountType,
  type DrinkPackage,
} from "../../../shared/drinks";
import { allPages, inventoryApi } from "../../services/core";
import { planningApi } from "../../services/planning";
import { SaveMessages, useSaveState } from "./tabs/common";

// FLOW-484: Settings › Records › Drink packages (Admin). The packages on the
// left, the chosen one's editor on the right. A package has a name, an optional
// client description and price per guest, and lines: a Bar Inventory item, its
// backups in order and an amount rule. Every change is audited by the API.
type DraftLine = { itemId: string; backups: string[]; type: DrinkAmountType; value: string };
type Draft = { name: string; clientDescription: string; price: string; lines: DraftLine[] };

const blank: Draft = { name: "", clientDescription: "", price: "", lines: [] };
const draftOf = (pkg: DrinkPackage): Draft => ({
  name: pkg.name,
  clientDescription: pkg.clientDescription,
  price: pkg.pricePerGuestCents === null ? "" : (pkg.pricePerGuestCents / 100).toFixed(2),
  lines: pkg.lines.map((line) => ({ itemId: line.itemId, backups: line.backups.map((b) => b.itemId), type: line.amount.type, value: String(line.amount.value) })),
});
const move = <V,>(list: V[], from: number, by: -1 | 1) => {
  const next = [...list];
  const to = from + by;
  if (to < 0 || to >= next.length) return list;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
};

export function DrinkPackagesCard() {
  const packages = useResource(["drink-packages"], () => planningApi.drinkPackages());
  const items = useResource(
    ["inventory-items", "bar"],
    () => allPages((cursor) => inventoryApi.list({ list: "bar" }, cursor)),
    { reference: true },
  );
  const namePlaceholder = useCopy("settings.drink-packages.name.placeholder", "e.g. Premium Open Bar");
  const [selected, setSelected] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const save = useSaveState();
  const list = packages.data ?? [];
  const current = list.find((pkg) => pkg.id === selected) ?? null;
  const live = (items.data ?? []).filter((item) => !item.archivedAt);
  const nameOf = (id: string) =>
    (items.data ?? []).find((item) => item.id === id)?.name
    ?? current?.lines.flatMap((line) => [{ itemId: line.itemId, itemName: line.itemName }, ...line.backups]).find((each) => each.itemId === id)?.itemName
    ?? "Unknown item";
  // A line whose item or backup is archived in Bar Inventory (AC5).
  const archived = (id: string) => current?.lines.some((line) => (line.itemId === id && line.archived) || line.backups.some((b) => b.itemId === id && b.archived)) ?? false;
  const open = (pkg: DrinkPackage | null) => {
    setSelected(pkg ? pkg.id : "new");
    setDraft(pkg ? draftOf(pkg) : blank);
  };
  const setLine = (index: number, change: Partial<DraftLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((line, i) => (i === index ? { ...line, ...change } : line)) }));
  const used = new Set(draft.lines.map((line) => line.itemId));
  const submit = () =>
    void save.run(async () => {
      const parsed = drinkPackageInputSchema.safeParse({
        name: draft.name,
        clientDescription: draft.clientDescription,
        pricePerGuestCents: draft.price.trim() === "" ? null : Math.round(Number(draft.price) * 100),
        lines: draft.lines.map((line) => ({ itemId: line.itemId, backups: line.backups, amount: { type: line.type, value: Number(line.value) } })),
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the package.");
      const result = selected === "new" || !current
        ? await planningApi.createDrinkPackage(parsed.data)
        : await planningApi.updateDrinkPackage(current.id, parsed.data);
      packages.reload();
      setSelected(result.id);
      setDraft(draftOf(result));
    }, "Package saved.");
  return (
    <Section title={<T id="settings.drink-packages.title">Drink packages</T>} collapsible>
      <div className="drink-packages">
        <aside className="drink-packages-list">
          <Button variant="outline" onClick={() => open(null)}>
            <Plus size={14} /> <T id="settings.drink-packages.new">New package</T>
          </Button>
          <ul aria-label="Drink packages">
            {list.map((pkg) => (
              <li key={pkg.id} data-selected={pkg.id === selected || undefined}>
                <button type="button" className="link-button" onClick={() => open(pkg)}>
                  {pkg.name}
                  {pkg.archived && <small className="muted"> <T id="settings.drink-packages.archived">(archived)</T></small>}
                  {pkg.warnings > 0 && <TriangleAlert size={14} aria-label="Has archived items" className="drink-packages-warn" />}
                </button>
              </li>
            ))}
            {!list.length && <li className="muted"><T id="settings.drink-packages.none">No packages yet.</T></li>}
          </ul>
        </aside>
        {selected !== null && (
          <form
            className="drink-packages-editor settings-form"
            aria-label="Drink package"
            noValidate
            onSubmit={(e) => { e.preventDefault(); submit(); }}
          >
            <SaveMessages error={save.error} notice={save.notice} />
            <FormField label={<T id="settings.drink-packages.name">Name</T>}>
              <input aria-label="Package name" maxLength={120} placeholder={namePlaceholder} data-copy-id="settings.drink-packages.name.placeholder"
                value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </FormField>
            <FormField label={<T id="settings.drink-packages.client-description">Client description (optional)</T>}>
              <textarea aria-label="Client description" rows={2} maxLength={2000} value={draft.clientDescription}
                onChange={(e) => setDraft({ ...draft, clientDescription: e.target.value })} />
            </FormField>
            <FormField label={<T id="settings.drink-packages.price">Price per guest (optional)</T>}>
              <input aria-label="Price per guest" inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
            </FormField>
            <ol className="drink-package-lines" aria-label="Package lines">
              {draft.lines.map((line, index) => (
                <li key={`${index}:${line.itemId}`} className="drink-package-line">
                  <div className="drink-package-line-main">
                    <Dropdown searchable aria-label={`Item of line ${index + 1}`} value={line.itemId}
                      options={[
                        ...(line.itemId && !live.some((item) => item.id === line.itemId) ? [{ value: line.itemId, label: nameOf(line.itemId) }] : []),
                        ...live.filter((item) => item.id === line.itemId || !used.has(item.id)).map((item) => ({ value: item.id, label: item.name })),
                      ]}
                      onValueChange={(itemId) => setLine(index, { itemId, backups: line.backups.filter((b) => b !== itemId) })} />
                    <Dropdown aria-label={`Amount of line ${index + 1}`} value={line.type}
                      onValueChange={(type) => setLine(index, { type: type as DrinkAmountType })}>
                      {drinkAmountTypes.map((type) => <option key={type} value={type}>{drinkAmountLabels[type]}</option>)}
                    </Dropdown>
                    <input className="drink-amount" aria-label={`Amount value of line ${index + 1}`} inputMode="decimal"
                      value={line.value} onChange={(e) => setLine(index, { value: e.target.value })} />
                    <Button variant="ghost" aria-label={`Move line ${index + 1} up`} disabled={index === 0}
                      onClick={() => setDraft((d) => ({ ...d, lines: move(d.lines, index, -1) }))}><ArrowUp size={14} /></Button>
                    <Button variant="ghost" aria-label={`Move line ${index + 1} down`} disabled={index === draft.lines.length - 1}
                      onClick={() => setDraft((d) => ({ ...d, lines: move(d.lines, index, 1) }))}><ArrowDown size={14} /></Button>
                    <Button variant="destructive-ghost" aria-label={`Remove line ${index + 1}`}
                      onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((_, i) => i !== index) }))}><Trash2 size={14} /></Button>
                  </div>
                  {[line.itemId, ...line.backups].some(archived) && (
                    <p role="status" className="warning-message drink-package-warning">
                      <TriangleAlert size={14} aria-hidden />
                      <T id="settings.drink-packages.archived-item">{"This line names an item archived in Bar Inventory. Choose another."}</T>
                    </p>
                  )}
                  <ol className="drink-package-backups" aria-label={`Backups of line ${index + 1}`}>
                    {line.backups.map((backup, b) => (
                      <li key={backup}>
                        <span><T id="settings.drink-packages.backup" values={{ number: b + 1 }}>{"Backup {number}"}</T>: {nameOf(backup)}</span>
                        <Button variant="ghost" aria-label={`Move backup ${b + 1} of line ${index + 1} up`} disabled={b === 0}
                          onClick={() => setLine(index, { backups: move(line.backups, b, -1) })}><ArrowUp size={14} /></Button>
                        <Button variant="ghost" aria-label={`Move backup ${b + 1} of line ${index + 1} down`} disabled={b === line.backups.length - 1}
                          onClick={() => setLine(index, { backups: move(line.backups, b, 1) })}><ArrowDown size={14} /></Button>
                        <Button variant="destructive-ghost" aria-label={`Remove backup ${b + 1} of line ${index + 1}`}
                          onClick={() => setLine(index, { backups: line.backups.filter((_, i) => i !== b) })}><Trash2 size={14} /></Button>
                      </li>
                    ))}
                  </ol>
                  {line.itemId && line.backups.length < MAX_BACKUPS && (
                    <Dropdown searchable aria-label={`Add a backup to line ${index + 1}`} value=""
                      placeholder={<T id="settings.drink-packages.add-backup">+ Add backup</T>}
                      options={live.filter((item) => item.id !== line.itemId && !line.backups.includes(item.id)).map((item) => ({ value: item.id, label: item.name }))}
                      onValueChange={(itemId) => itemId && setLine(index, { backups: [...line.backups, itemId] })} />
                  )}
                </li>
              ))}
            </ol>
            <Button variant="outline" onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, { itemId: "", backups: [], type: "per_guest", value: "1" }] }))}>
              <Plus size={14} /> <T id="settings.drink-packages.add-line">Add line</T>
            </Button>
            <div className="form-actions">
              <Button type="submit" disabled={save.busy}><T id="settings.drink-packages.save">Save package</T></Button>
              {current && (
                <Button variant="outline" disabled={save.busy}
                  onClick={() => void save.run(async () => {
                    await planningApi.setDrinkPackageArchived(current.id, !current.archived);
                    packages.reload();
                  }, current.archived ? "Package restored." : "Package archived.")}>
                  {current.archived ? <T id="settings.drink-packages.restore">Restore</T> : <T id="settings.drink-packages.archive">Archive</T>}
                </Button>
              )}
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}

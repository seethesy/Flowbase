import { T } from "../../app/copy";
import { confirmDialog, promptDialog } from "../../components/shared/dialog";

// FLOW-667: the questions Archive and Lost ask, the same on every screen that
// offers them (event page, Operations page, Events tables, lead inbox).

// Archive: true to go ahead.
export const confirmArchive = (name: string) =>
  confirmDialog({
    title: <T id="events.confirm-archive.title" values={{ name }}>{"Archive {name}?"}</T>,
    body: <p><T id="events.confirm-archive.body">It leaves Events and Sales lists. You can restore it later.</T></p>,
    confirmLabel: <T id="events.confirm-archive.archive">Archive</T>,
    cancelLabel: <T id="events.confirm-archive.cancel">Cancel</T>,
  });

// Lost: the optional reason ("" when left empty), or null for Cancel. No
// reason is required anywhere (Art, 2026-12-07). `count` asks for several
// selected records at once.
export const confirmLost = (target: { name: string } | { count: number }) =>
  promptDialog({
    title: "name" in target
      ? <T id="events.confirm-lost.title" values={{ name: target.name }}>{"Mark {name} as Lost?"}</T>
      : <T id="events.confirm-lost.title-many" values={{ count: target.count }}>{"Mark {count} records as Lost?"}</T>,
    input: { label: <T id="events.confirm-lost.reason">Reason (optional)</T>, ariaLabel: "Reason (optional)", maxLength: 1000 },
    confirmLabel: <T id="events.confirm-lost.mark-lost">Mark lost</T>,
    cancelLabel: <T id="events.confirm-lost.cancel">Cancel</T>,
  });

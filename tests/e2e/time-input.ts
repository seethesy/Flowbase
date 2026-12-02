import type { Locator, Page } from "@playwright/test";

// A time box (FLOW-434) takes typed text (a combobox: it suggests times, FLOW-453): "18:30" is typed as "6:30 PM".
export async function setTime(scope: Locator | Page, label: string, value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  const box = scope.getByRole("combobox", { name: label, exact: true });
  await box.fill(`${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`);
  await box.blur();
}

export async function setDateTime(scope: Locator | Page, label: string, value: string) {
  const [date, time] = value.split("T");
  await scope.getByLabel(`${label} date`).fill(date);
  await setTime(scope, `${label} time`, time);
}

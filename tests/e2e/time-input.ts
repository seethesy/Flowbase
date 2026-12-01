import type { Locator, Page } from "@playwright/test";
import { choose } from "./dropdown";

export async function setTime(scope: Locator | Page, label: string, value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  const selectPart = async (part: string, option: string) => {
    await choose(scope.getByRole("combobox", { name: `${label} ${part}` }), { label: option });
  };
  await selectPart("hour", String(hours % 12 || 12));
  await selectPart("minute", String(minutes).padStart(2, "0"));
  await selectPart("AM or PM", hours < 12 ? "AM" : "PM");
}

export async function setDateTime(scope: Locator | Page, label: string, value: string) {
  const [date, time] = value.split("T");
  await scope.getByLabel(`${label} date`).fill(date);
  await setTime(scope, `${label} time`, time);
}

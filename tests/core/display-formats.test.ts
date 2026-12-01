// @vitest-environment node
import { expect, it } from "vitest";
import { formatBusinessInstant, formatBusinessTime } from "../../shared/time";
import { formatPhone } from "../../shared/phone";
import { fieldRegistry } from "../../shared/fields";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

it("shows wall times in the 12-hour clock", () => {
  expect(formatBusinessTime("14:30")).toBe("2:30 PM");
  expect(formatBusinessTime("00:00")).toBe("12:00 AM");
  expect(formatBusinessTime("12:00")).toBe("12:00 PM");
  expect(formatBusinessTime(null)).toBe("");
});

it("uses New York wall time on both sides of daylight saving time", () => {
  expect(formatBusinessInstant("2026-03-08T06:59:00Z")).toBe("1:59 AM");
  expect(formatBusinessInstant("2026-03-08T07:00:00Z")).toBe("3:00 AM");
});

it("formats plain North American phones and preserves others", () => {
  expect(formatPhone("5403761139")).toBe("(540) 376-1139");
  expect(formatPhone("+1 540-376-1139")).toBe("(540) 376-1139");
  expect(formatPhone("540.376.1139")).toBe("(540) 376-1139");
  expect(formatPhone("+44 20 7946 0958")).toBe("+44 20 7946 0958");
  expect(formatPhone("540-376-1139 x12")).toBe("540-376-1139 x12");
});

it("marks all registry phone fields as phone", () => {
  for (const source of Object.values(fieldRegistry))
    for (const field of source.fields)
      if (/phone|mobile/i.test(field.key)) expect(field.type).toBe("phone");
});

it("keeps direct display clock formatting out of screens", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.(ts|tsx)$/.test(entry.name) ? [join(dir, entry.name)] : []);
  for (const file of [...files("src"), ...files("shared")].filter((name) => !name.replaceAll("\\", "/").endsWith("shared/time.ts"))) {
    const source = readFileSync(file, "utf8");
    expect(source, file).not.toMatch(/\.toLocaleTimeString\s*\(|\bhourCycle\s*:/);
  }
});

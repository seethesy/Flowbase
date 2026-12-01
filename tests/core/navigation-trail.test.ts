// @vitest-environment node
import { expect, it } from "vitest";
import { collapseTrail } from "../../src/app/navigation-trail";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

it("keeps short trails and collapses the middle of long ones", () => {
  expect(collapseTrail([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4, 5]);
  expect(collapseTrail([1, 2, 3, 4, 5, 6])).toEqual([1, 2, null, 5, 6]);
});

it("routes every page back control through TrailBackLink", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : entry.name.endsWith(".tsx") ? [join(dir, entry.name)] : []);
  for (const file of files("src"))
    expect(readFileSync(file, "utf8"), file).not.toMatch(/<(?:Link|button)\b[^>]*className="back-link"/);
});

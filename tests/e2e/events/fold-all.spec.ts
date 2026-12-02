import { expect, test, type Page } from "../auth-fixture";
import { fallGala, juniper } from "../fixtures";
import { seedRecords } from "../database";
import { boxOf } from "../settings/page-grid-helpers";

// FLOW-421: the fold-all control is plain "Expand ⌄" / "Collapse ⌃" text at
// the right end of the back arrow's row, adding no line of its own.
test.use({ openCards: false });

const expand = (page: Page) => page.getByRole("button", { name: "Expand", exact: true });
const collapse = (page: Page) => page.getByRole("button", { name: "Collapse", exact: true });

test("on an Event page it sits at the right end of the back arrow's row and switches its label (AC1, AC2)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  // Some event cards start folded (FLOW-350), so it reads Expand.
  const control = expand(page);
  await expect(control).toBeVisible();
  await expect(control.locator("svg")).toHaveCount(1);
  const style = await control.evaluate((element) => {
    const css = getComputedStyle(element);
    return { border: css.borderTopStyle, background: css.backgroundColor, padding: css.paddingLeft, cursor: css.cursor };
  });
  expect(style).toEqual({ border: "none", background: "rgba(0, 0, 0, 0)", padding: "0px", cursor: "pointer" });

  const back = await boxOf(page.locator("#main-content .back-link"));
  const row = await boxOf(page.locator("#main-content .page-top-row"));
  const own = await boxOf(control);
  const main = await boxOf(page.locator(".record-heading"));
  // Same row as the back arrow, at its right end, and the row is no taller
  // than the back arrow: the content doesn't move down for it.
  expect(Math.abs(own.y + own.height / 2 - (back.y + back.height / 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(own.x + own.width - (row.x + row.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(row.width - main.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(row.height - back.height)).toBeLessThanOrEqual(1);
  expect(own.x).toBeGreaterThan(back.x + back.width);

  await control.click();
  await expect(collapse(page)).toBeVisible();
  for (const title of ["Event files", "History"])
    await expect(page.getByRole("button", { name: `Fold ${title}`, exact: true })).toHaveAttribute("aria-expanded", "true");
  await collapse(page).click();
  await expect(expand(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Fold Notes", exact: true })).toHaveCount(0);
});

test("it is reachable and operable by keyboard with a visible focus ring (AC4)", async ({ page }) => {
  await seedRecords({ clients: [juniper()], events: [fallGala()] });
  await page.goto(`/#/events/${fallGala().id}`);
  await page.locator("#main-content .back-link").focus();
  await page.keyboard.press("Tab");
  const control = expand(page);
  await expect(control).toBeFocused();
  expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(collapse(page)).toBeFocused();
  await page.keyboard.press(" ");
  await expect(expand(page)).toBeFocused();
});

test("without a back arrow it is right-aligned on the top row; without folding cards it is absent (AC3)", async ({ page }) => {
  await page.goto("/#/settings");
  const control = collapse(page);
  await expect(control).toBeVisible();
  const heading = await boxOf(page.locator("#main-content .page-heading"));
  const own = await boxOf(control);
  expect(Math.abs(own.x + own.width - (heading.x + heading.width))).toBeLessThanOrEqual(1);
  expect(own.y).toBeGreaterThanOrEqual(heading.y - 1);
  expect(own.y + own.height).toBeLessThanOrEqual(heading.y + heading.height + 1);

  await page.goto("/#/inventory/bar");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(expand(page)).toHaveCount(0);
  await expect(collapse(page)).toHaveCount(0);
});

import { test, expect } from "../auth-fixture";

// FLOW-503 on the real Worker and database: Settings › Usage shows Supabase
// Storage against the Supabase Pro plan's 100 GB, and no R2 row.
test("the usage page shows Supabase Storage and the Pro plan limits (AC1, AC4)", async ({ page }) => {
  await page.goto("/#/settings/usage");
  const rows = page.getByRole("listitem");
  const storage = rows.filter({ hasText: "Supabase Storage:" });
  await expect(storage).toHaveCount(1);
  await expect(storage).toContainText("/ 102400.0 MB");
  await expect(rows.filter({ hasText: "Supabase database:" })).toContainText("/ 8192.0 MB");
  await expect(page.getByText(/R2 storage/)).toHaveCount(0);
  await expect(page.getByLabel("Supabase Storage bytes")).toHaveValue(String(100 * 1024 ** 3));
});

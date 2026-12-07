import { test, expect } from "../auth-fixture";
import { startEditing } from "../live-edit";
import { expectNoCrowding } from "../no-crowding";

test("the app runs with enforced CSP and the editor docked", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  await startEditing(page);
  await expectNoCrowding(page.getByRole("toolbar", { name: "Page editor" }));
});

test("another origin embeds the inquiry but cannot frame the app", async ({ browser, baseURL }) => {
  // A separate context intentionally triggers a framing violation. All ordinary
  // app contexts keep the shared no-CSP-violation assertion enabled.
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const violations: string[] = [];
    page.on("console", (message) => {
      if (/frame-ancestors|X-Frame-Options/i.test(message.text())) violations.push(message.text());
    });
    await page.route("http://embedding.example.test/", (route) => route.fulfill({
      contentType: "text/html", body: `<iframe title="Inquiry" src="${baseURL}/inquiry.html"></iframe><iframe title="App" src="${baseURL}/"></iframe>`,
    }));
    await page.goto("http://embedding.example.test/");
    await expect(page.frameLocator('iframe[title="Inquiry"]').getByRole("button", { name: "Send inquiry" })).toBeVisible();
    await expect.poll(() => violations.length).toBeGreaterThan(0);
    await expect(page.frameLocator('iframe[title="App"]').locator("#root")).toHaveCount(0);
  } finally { await context.close(); }
});

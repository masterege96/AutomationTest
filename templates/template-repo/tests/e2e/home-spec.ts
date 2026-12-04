import { expect, test } from "@playwright/test";

// Template smoke test (task 4i, Q4): the placeholder page renders and carries the baseline security headers from
// next.config.ts (rules/security-baseline.md). Replace or extend it with your app's journeys.
test("the home page renders with the baseline security headers", async ({ page }) => {
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const h = res!.headers();
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["strict-transport-security"]).toContain("max-age=");
});

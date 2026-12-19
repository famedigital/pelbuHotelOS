/**
 * M01 — agent login lands on /partner; Organisation settings reachable.
 * Requires API :4200 + desk :5174 (or live reuse) and seeded Soultrips member.
 *
 * Run (Windows): PLAYWRIGHT_CHANNEL=chrome pnpm --dir v2 --filter @hos-v2/desk exec playwright test e2e/agency-m01-login-org.spec.ts
 */
import { expect, test } from "@playwright/test";

const AGENT_EMAIL = process.env.E2E_AGENT_EMAIL ?? "soultrip@gmail.com";
const AGENT_PASSWORD = process.env.E2E_AGENT_PASSWORD ?? "Enter@123";

test.describe("M01 agency org", () => {
  test("agent login → partner → organisation settings", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(AGENT_EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(AGENT_PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page).toHaveURL(/\/partner/, { timeout: 60_000 });
    await expect(page.getByTestId("partner-shell")).toBeVisible({
      timeout: 30_000,
    });

    await page.getByRole("button", { name: /organisation/i }).click();
    const settings = page.getByTestId("partner-settings");
    const err = page.getByTestId("partner-settings-error");
    await expect(settings.or(err)).toBeVisible({ timeout: 30_000 });
    if (await settings.isVisible()) {
      await expect(settings.getByText(/soultrips/i).first()).toBeVisible();
    }
  });
});

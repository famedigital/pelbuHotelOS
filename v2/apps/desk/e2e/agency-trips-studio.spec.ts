/**
 * Trips studio — template create + timeline visible.
 * Requires API :4200 + desk :5174 and seeded Soultrips member.
 *
 * Run (Windows): PLAYWRIGHT_CHANNEL=chrome pnpm --dir v2 --filter @hos-v2/desk exec playwright test e2e/agency-trips-studio.spec.ts
 */
import { expect, test } from "@playwright/test";

const AGENT_EMAIL = process.env.E2E_AGENT_EMAIL ?? "soultrip@gmail.com";
const AGENT_PASSWORD = process.env.E2E_AGENT_PASSWORD ?? "Enter@123";

test.describe("Trips studio", () => {
  test("agent opens Trips → new from template → timeline", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/login");
    await page.locator("#hos-email, input[type='email']").first().fill(AGENT_EMAIL);
    await page.locator("#hos-password, input[type='password']").first().fill(AGENT_PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page).toHaveURL(/\/partner/, { timeout: 60_000 });
    await expect(page.getByTestId("partner-shell")).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: /^trips$/i }).click();
    await expect(page.getByTestId("partner-trips")).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("trips-new").click();
    await expect(page.getByTestId("trips-wizard")).toBeVisible();

    const client = `E2E FIT ${Date.now()}`;
    const wizard = page.getByTestId("trips-wizard");
    await wizard.getByLabel(/client name/i).fill(client);

    const iso = new Date();
    iso.setUTCDate(iso.getUTCDate() + 14);
    const startIso = iso.toISOString().slice(0, 10);
    await wizard.locator('input[type="date"]').fill(startIso);

    await wizard.getByRole("button", { name: /^next$/i }).click();
    await wizard.getByRole("button", { name: /^next$/i }).click();

    await page.getByTestId("trips-create-template").click();

    await expect(page.getByTestId("partner-trips-studio")).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByTestId("trip-day-0")).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("trips-tab-docs").click();
    await page.getByTestId("trips-pack-guest").click();
  });
});

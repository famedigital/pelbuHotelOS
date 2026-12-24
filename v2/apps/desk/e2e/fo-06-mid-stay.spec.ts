/**
 * Mid-stay changes (Wave 1) on demo-hotel:
 * 3-night walk-in checked in today → night 1 made free (FOC, reason) → guest leaves early
 * (unused nights reversed, early-departure fee posted) → settle → checked out.
 * Money is server-acked (stay.rebillNights / reservations.earlyDeparture). Needs E2E_DATABASE_URL.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  E2E_DEMO_PROPERTY,
  pickSellableRoomType,
  readDeskBearer,
  unlockKarma,
} from "./helpers/unlock-staff";

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function settlePersonal(page: Page): Promise<void> {
  const collect = page.getByRole("button", { name: /^(Tender|Collect)/i }).first();
  if (await collect.isVisible().catch(() => false)) {
    await collect.click({ force: true });
    await page.waitForTimeout(300);
  }
  const rma = page.getByTestId("stayhub-rma-qr");
  if (!(await rma.isVisible().catch(() => false))) return;
  await rma.click({ force: true });
  const confirm = page.getByTestId("stayhub-confirm-qr-paid");
  if (!(await confirm.isVisible().catch(() => false))) return;
  await confirm.click({ force: true });
  await expect
    .poll(
      () =>
        page
          .locator("[data-sonner-toast]")
          .filter({ hasText: /Settled|Nothing to settle|Nothing due/i })
          .count(),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);
  await page.waitForTimeout(1_000);
}

test.describe("Mid-stay changes", () => {
  test("free night 1, then leave early with a fee, then check out", async ({ page, request }) => {
    await unlockKarma(page);
    const bearer = await readDeskBearer(page);
    const propertyId =
      (await page.evaluate(() => localStorage.getItem("hos.v2.propertyId"))) ||
      E2E_DEMO_PROPERTY.id;
    const day = await request.get(`${API}/v1/desk/day?propertyId=${propertyId}`, {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    expect(day.ok()).toBeTruthy();
    const businessDate = ((await day.json()) as { businessDate?: string }).businessDate;
    expect(businessDate, "business date").toBeTruthy();
    const checkIn = businessDate!;
    const checkOut = addDays(checkIn, 3);

    const guest = `MidStay E2E ${Date.now().toString(36)}`;
    await page.getByRole("button", { name: /Fast Book/i }).first().click();
    await page.getByRole("button", { name: /^Walk-in$/ }).click();
    await page.getByTestId("fast-book-guest-name").fill(guest);
    await page.getByLabel("Check-in", { exact: true }).fill(checkIn);
    await page.getByLabel("Check-out", { exact: true }).fill(checkOut);
    await pickSellableRoomType(page);
    const submit = page.getByTestId("fast-book-submit");
    await expect(submit).toBeEnabled({ timeout: 10_000 });
    await submit.click({ force: true });
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: /Booking confirmed/i }).first(),
    ).toBeVisible({ timeout: 60_000 });

    const assign = page.getByRole("button", { name: /^Assign room$/ });
    await expect(assign).toBeVisible({ timeout: 15_000 });
    await assign.evaluate((el: HTMLElement) => el.click());
    const best = page.getByRole("button", { name: /Best/i }).first();
    await expect(best).toBeVisible({ timeout: 15_000 });
    await best.evaluate((el: HTMLElement) => el.click());

    const checkInBtn = page.getByTestId("stayhub-check-in").first();
    await expect(checkInBtn).toBeEnabled({ timeout: 30_000 });
    await checkInBtn.evaluate((el: HTMLElement) => el.click());
    await expect(page.getByTestId("stayhub-doc-capture")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("stayhub-doc-id").fill(`P-MS-${Date.now().toString(36)}`);
    await page.getByTestId("stayhub-doc-nat").fill("International");
    await page.getByTestId("stayhub-doc-confirm").click({ force: true });
    await expect(page.getByTestId("stayhub-leave-early")).toBeVisible({ timeout: 60_000 });

    const hub = page.getByRole("dialog", { name: /StayHub/i });

    /* Night 1 free: reason required, server reverses the posted room night only. */
    await hub.getByRole("button", { name: /^Room$/ }).evaluate((el: HTMLElement) => el.click());
    const night1 = page.getByTestId(`stayhub-foc-night-${checkIn}`);
    await expect(night1).toBeVisible({ timeout: 15_000 });
    await night1.getByRole("checkbox").check({ force: true });
    await night1.getByPlaceholder(/Why is this night free/i).fill("AC broken night 1");
    await night1.getByRole("button", { name: /Make free/i }).click({ force: true });
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: /folio updated|FOC/i }).first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(hub.getByText(/Reversal · Room .* AC broken night 1/i).first()).toBeVisible({
      timeout: 20_000,
    });

    /* Leave early: unused nights come off, fee posts, then checkout runs. */
    await page.getByTestId("stayhub-leave-early").evaluate((el: HTMLElement) => el.click());
    await expect(page.getByTestId("stayhub-leave-early-panel")).toBeVisible();
    await page.getByTestId("stayhub-leave-early-reason").fill("Family emergency");
    await page.getByTestId("stayhub-leave-early-fee").fill("500");
    await page.getByTestId("stayhub-leave-early-confirm").click({ force: true });
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: new RegExp(`Check-out moved to ${addDays(checkIn, 1)}`) })
        .first(),
    ).toBeVisible({ timeout: 30_000 });

    let checkedOut = false;
    for (let i = 0; i < 8 && !checkedOut; i += 1) {
      if (
        (await page.locator("[data-sonner-toast]").filter({ hasText: /Checked out/i }).count()) > 0
      ) {
        checkedOut = true;
        break;
      }
      await settlePersonal(page);
      const out = page.getByTestId("stayhub-check-out").first();
      if (await out.isVisible().catch(() => false)) {
        await out.click({ force: true });
        await page.waitForTimeout(1_500);
      }
      checkedOut =
        (await page.locator("[data-sonner-toast]").filter({ hasText: /Checked out/i }).count()) > 0 ||
        (await hub.getByText(/checked out/i).count()) > 0;
    }
    expect(checkedOut, "early checkout did not complete").toBeTruthy();
    await expect(hub.getByText(/Early departure fee · Family emergency/i).first()).toBeVisible();
  });
});

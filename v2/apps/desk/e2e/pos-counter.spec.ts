/**
 * Restaurant Counter (GoKora HospitalityTouchTill) on durable server checks.
 * Walk-in: add dish → Fire (KOT) → Cash with change → gapless INV-POS serial; replay-safe Pay.
 */
import { test, expect } from "@playwright/test";
import { unlockKarma } from "./helpers/unlock-staff";
import { counterAddFirstDish, counterFire, counterOpenPay } from "./helpers/pos-counter";

test.describe.serial("POS Counter · walk-in cash", () => {
  test("add → fire → cash settle issues INV-POS with change", async ({ page }) => {
    test.setTimeout(120_000);
    await unlockKarma(page);
    await counterAddFirstDish(page);
    await counterFire(page);
    await counterOpenPay(page);

    const dueText = await page.getByTestId("hospitality-pay-due").innerText();
    const due = Number(dueText.replace(/[^0-9.]/g, ""));
    expect(due).toBeGreaterThan(0);

    await page.getByTestId("hospitality-pay-cash").click();
    const given = Math.ceil(due / 100) * 100 + 100;
    await page.getByTestId("hospitality-pay-cash-given").fill(String(given));
    await expect(page.getByTestId("hospitality-pay-change")).toContainText(
      `Change Nu ${(given - due).toFixed(0)}`,
    );

    const confirm = page.getByTestId("hospitality-pay-confirm");
    await confirm.dblclick();
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: /Paid · INV-POS-\d{4}-\d{4}/ }),
    ).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("hospitality-pay-sheet")).toBeHidden();
  });

  test("cash short blocks confirm (no server write)", async ({ page }) => {
    test.setTimeout(90_000);
    await unlockKarma(page);
    await counterAddFirstDish(page);
    await counterOpenPay(page);
    await page.getByTestId("hospitality-pay-cash").click();
    await page.getByTestId("hospitality-pay-cash-given").fill("1");
    await expect(page.getByText(/Cash short/i)).toBeVisible();
    await expect(page.getByTestId("hospitality-pay-confirm")).toBeDisabled();
  });
});

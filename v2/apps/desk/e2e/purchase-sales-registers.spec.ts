/**
 * GoKora-layout Purchase bills, New bill grid, Counter recent, and Sales register.
 * demo-hotel only. Does not void live property data.
 */
import { test, expect } from "@playwright/test";
import { unlockAuditor, unlockKarma } from "./helpers/unlock-staff";
import { counterAddFirstDish, counterFire, counterOpenPay } from "./helpers/pos-counter";

test.describe.serial("Purchase · New bill · Sales · Recent", () => {
  test("purchase register opens New bill as a full-page grid", async ({ page }) => {
    test.setTimeout(90_000);
    await unlockAuditor(page);
    await page.goto("/purchases");
    await expect(page.getByRole("button", { name: /New bill/i }).first()).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("purchase-new-bill").click();
    await expect(page).toHaveURL(/\/purchases\/new/);
    await expect(page.getByTestId("purchase-new-bill-grid")).toBeVisible();
    await expect(page.getByLabel("Supplier name")).toBeVisible();
    await expect(page.getByTestId("purchase-save-bill")).toBeVisible();
    await page.getByRole("button", { name: /Bills/i }).click();
    await expect(page).toHaveURL(/\/purchases$/);
  });

  test("cash New bill without CFM stays blocked", async ({ page }) => {
    test.setTimeout(90_000);
    await unlockAuditor(page);
    await page.goto("/purchases/new");
    await expect(page.getByTestId("purchase-new-bill-grid")).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Supplier name").fill("E2E Purchase Supplier");
    await page.getByLabel("Invoice number").fill(`E2E-${Date.now()}`);
    await page.getByRole("button", { name: "Paid" }).click();
    await page.getByLabel("Product 1").fill("E2E rice");
    await page.getByLabel("Qty 1").fill("1");
    await page.getByLabel("Cost 1").fill("100");
    await page.getByTestId("purchase-save-bill").click();
    await expect(page.getByText(/Cash bill needs an open CFM advance/i)).toBeVisible();
  });

  test("counter PgUp lists a settled bill and Sales opens the same invoice", async ({ page }) => {
    test.setTimeout(150_000);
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
    await page.getByTestId("hospitality-pay-confirm").click();
    const paid = page.locator("[data-sonner-toast]").filter({ hasText: /Paid · INV-POS-\d{4}-\d{4}/ });
    await expect(paid).toHaveCount(1, { timeout: 30_000 });
    const toastText = await paid.innerText();
    const inv = toastText.match(/INV-POS-\d{4}-\d{4}/)?.[0];
    expect(inv).toBeTruthy();

    await page.keyboard.press("PageUp");
    await expect(page.getByTestId("pos-recent-sheet")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("pos-recent-sheet")).toContainText(inv!);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pos-recent-sheet")).toBeHidden();

    await page.goto("/sales");
    await expect(page.getByText("Sales").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(inv!)).toBeVisible({ timeout: 20_000 });
    await page.getByText(inv!).first().click();
    await expect(page.getByTestId("sales-bill-sidebar")).toBeVisible();
  });
});

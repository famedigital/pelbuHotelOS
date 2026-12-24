import { expect, type Page } from "@playwright/test";

/** After FastBook save, confirmation replaces StayHub. Open the stay when the journey needs StayHub. */
export async function openStayFromFastBookConfirm(page: Page) {
  const confirm = page.getByTestId("fast-book-confirm");
  await expect(confirm).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("fast-book-confirm-open-stay").click();
  await expect(confirm).toBeHidden({ timeout: 10_000 });
}

/** Fill the check-in guest grid and submit. Works for FIT and group lead-all. */
export async function completeCheckInGrid(page: Page, docId: string) {
  const grid = page.getByTestId("check-in-guest-grid");
  await expect(grid).toBeVisible({ timeout: 15_000 });
  const idField = grid.locator("[data-testid^=check-in-id-]").first();
  await idField.fill(docId);
  await page.getByTestId("check-in-guest-submit").click();
  const pin = page.getByTestId("check-in-dirty-pin");
  if (await pin.isVisible().catch(() => false)) {
    throw new Error("Check-in grid asked for a dirty-room PIN");
  }
  await expect(grid).toBeHidden({ timeout: 30_000 });
}

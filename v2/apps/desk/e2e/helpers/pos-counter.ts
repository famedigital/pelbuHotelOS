import { expect, type Page } from "@playwright/test";

/** Open the restaurant Counter (GoKora HospitalityTouchTill) and start a walk-in ticket with one dish. */
export async function counterAddFirstDish(page: Page): Promise<string> {
  await page.goto("/pos");
  await expect(page.getByTestId("pos-counter")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /New\s*Walk-in/i }).click();
  await expect(page.getByTestId("hospitality-ticket-pane")).toContainText(/Takeaway/i, {
    timeout: 15_000,
  });
  await page.getByTestId("hospitality-menu-alt-l").click();
  const list = page.getByTestId("dish-find-list");
  await expect(list.locator("button").first()).toBeVisible({ timeout: 15_000 });
  const rowLines = (await list.locator("button").first().innerText())
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const dishName =
    rowLines.find((l) => !/^nu\b/i.test(l) && l !== l.toUpperCase()) ?? rowLines[0] ?? "";
  await list.locator("button").first().click();
  await expect(page.getByTestId("dish-add-slideover")).toBeVisible();
  await page.getByTestId("dish-add-confirm").click();
  const pane = page.getByTestId("hospitality-ticket-pane");
  await expect(pane.getByText(dishName, { exact: false }).first()).toBeVisible({ timeout: 15_000 });
  /* Alt+L loop reopens Find after each add — Esc closes it before Send / Pay. */
  const find = page.getByTestId("dish-find-sheet");
  if (await find.isVisible().catch(() => false)) {
    await page.getByTestId("hospitality-menu-find").press("Escape");
    await expect(find).toBeHidden();
  }
  return dishName;
}

export async function counterFire(page: Page) {
  await page.getByTestId("hospitality-fire").click();
  const kot = page.getByRole("dialog", { name: "Kitchen ticket" });
  await expect(kot).toBeVisible({ timeout: 20_000 });
  await kot.getByRole("button", { name: /Close · Esc/ }).click();
  await expect(kot).toBeHidden();
  await expect(page.getByTestId("hospitality-ticket-pane").getByText("Sent").first()).toBeVisible();
}

export async function counterOpenPay(page: Page) {
  await page.getByTestId("hospitality-tender").click();
  await expect(page.getByTestId("hospitality-pay-sheet")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("hospitality-pay-paper-a4")).toBeVisible();
  await expect(page.getByTestId("hospitality-pay-paper-thermal")).toBeVisible();
  await expect(page.getByTestId("hospitality-pay-paper-whatsapp")).toBeVisible();
  await page.getByTestId("hospitality-pay-paper-thermal").click();
}

/** Room charge to an in-house guest; posts to the guest folio (no INV serial). */
export async function counterRoomCharge(page: Page, guestHint: string) {
  await counterAddFirstDish(page);
  await counterFire(page);
  await counterOpenPay(page);
  await page.getByTestId("hospitality-pay-room").click();
  const roomPanel = page.getByTestId("hospitality-pay-room-panel");
  await expect(roomPanel).toBeVisible();
  await roomPanel.getByPlaceholder(/Room or guest name/i).fill(guestHint.slice(0, 12));
  const pick = roomPanel.locator('button[data-testid^="hospitality-room-"]').first();
  await expect(pick, `in-house guest for ${guestHint}`).toBeVisible({ timeout: 10_000 });
  await pick.click();
  await page.getByTestId("hospitality-pay-confirm").click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: /Charged to room folio/i }),
  ).toBeVisible({ timeout: 30_000 });
}

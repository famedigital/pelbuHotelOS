/**
 * Bar stock control on a throwaway tenant (demo-hotel / e2e-* only — unlock helper refuses others).
 * Receive a carton → sell a peg + a bottle (drain inside settle) → staff drink with manager PIN →
 * blind shift count (no expected leaks) → two-PIN sign → manager accept journals the gap → board shows it.
 */
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { readDeskBearer, unlockStaff } from "./helpers/unlock-staff";

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";
const MANAGER_PIN = process.env.E2E_MANAGER_PIN?.trim() || "4567";
const OUT_STAFF = process.env.E2E_BAR_OUT_NAME?.trim() || "Choki Wangmo";
const OUT_PIN = process.env.E2E_BAR_OUT_PIN?.trim() || "1234";
const IN_STAFF = process.env.E2E_BAR_IN_NAME?.trim() || "Rigzang";
const IN_PIN = process.env.E2E_BAR_IN_PIN?.trim() || "3456";

const BOTTLE_ML = 750;
const CASE = 12;
const PEG = 30;

type Ok<T> = { ok: true; data: T };
type Fail = { ok: false; error: string; code?: string };

function rawCommander(request: APIRequestContext, bearer: string, propertyId: string) {
  return async function runRaw<T>(command: string, input: Record<string, unknown>): Promise<Ok<T> | Fail> {
    const res = await request.post(`${API}/v1/command`, {
      headers: { Authorization: `Bearer ${bearer}` },
      data: {
        command,
        input: { ...input, propertyId },
        actor: { staffId: "3812d45d-606c-4e3b-a70f-7dbbbcc11173", role: "gm", propertyId, tenantId: propertyId },
      },
    });
    return (await res.json()) as Ok<T> | Fail;
  };
}

function commander(request: APIRequestContext, bearer: string, propertyId: string) {
  const runRaw = rawCommander(request, bearer, propertyId);
  return async function run<T>(command: string, input: Record<string, unknown>): Promise<T> {
    const body = await runRaw<T>(command, input);
    if (!body.ok) throw new Error(`${command}: ${body.error}`);
    return body.data;
  };
}

type BoardItem = { skuId: string; code: string; onHandBase: number; trackBar: boolean };

async function unlockGm(page: Page) {
  await unlockStaff(page, "ugyen", "4567", {
    waitLiveSync: false,
    homePath: "/bar-stock",
    ready: async () => {
      await expect(page.getByTestId("bar-stock-page")).toBeVisible({ timeout: 25_000 });
    },
  });
  const propertyId = await page.evaluate(() => localStorage.getItem("hos.v2.propertyId"));
  if (!propertyId) throw new Error("No e2e property after unlock");
  const bearer = await readDeskBearer(page);
  return {
    propertyId,
    run: commander(page.request, bearer, propertyId),
    runRaw: rawCommander(page.request, bearer, propertyId),
  };
}

test.describe.serial("Bar stock · ledger + blind count", () => {
  test("carton in → peg + bottle sold → staff drink → blind count → accept → board variance", async ({ page }) => {
    test.setTimeout(180_000);
    const { run } = await unlockGm(page);
    const code = `E2E-WSK-${Date.now().toString(36).toUpperCase()}`;

    /* Clean slate: only this run's bottle is on the count; close any leftover signed count. */
    const leftover = await run<{ count: { id: string; status: string } | null }>("bar.count.current", {});
    if (leftover.count?.status === "submitted") {
      await run("bar.count.accept", { countId: leftover.count.id, idempotencyKey: crypto.randomUUID() });
    }
    const before = await run<{ items: BoardItem[] }>("bar.board", { includeUntracked: true, limit: 300 });
    for (const it of before.items.filter((i) => i.trackBar)) {
      await run("bar.skus.update", { skuId: it.skuId, trackBar: false });
    }

    /* SKU + carton receive (carton → 12 bottles → 9000 ml). */
    await run("inventory.skus.upsert", {
      code,
      name: `E2E Whisky ${code.slice(-5)}`,
      category: "bar",
      baseUom: "ml",
      packUom: "bottle",
      packSize: BOTTLE_ML,
      caseSize: CASE,
      pourMl: PEG,
      costPerBase: 2,
    });
    const listed = await run<{ items: BoardItem[] }>("bar.board", { includeUntracked: true, q: code, limit: 5 });
    const sku = listed.items.find((i) => i.code === code);
    expect(sku, "seeded SKU on board").toBeTruthy();
    await run("bar.skus.update", {
      skuId: sku!.skuId,
      trackBar: true,
      barGroup: "whisky",
      pegPriceNu: 150,
      sellPriceNu: 3000,
      shelfOrder: 1,
    });
    await run("inventory.receivePurchase", {
      billRef: `E2E-${code}`,
      supplierName: "E2E Supplier",
      lines: [{ skuId: sku!.skuId, unit: "carton", qty: 1, unitCostBtn: 18000 }],
      idempotencyKey: crypto.randomUUID(),
    });
    const afterReceive = await run<{ items: BoardItem[] }>("bar.board", { q: code, limit: 5 });
    expect(afterReceive.items[0]?.onHandBase).toBe(CASE * BOTTLE_ML);

    /* Sell a peg and a bottle through the till commands; drain happens inside settle. */
    const peg = await run<{ id: string }>("menu.upsert", {
      name: `${code} peg`,
      category: "bar",
      netPrice: 150,
      sellSize: "pek",
      inventorySkuCode: code,
      idempotencyKey: crypto.randomUUID(),
    });
    const bottle = await run<{ id: string }>("menu.upsert", {
      name: `${code} bottle`,
      category: "bar",
      netPrice: 3000,
      sellSize: "bottle",
      inventorySkuCode: code,
      idempotencyKey: crypto.randomUUID(),
    });
    const { checkId } = await run<{ checkId: string }>("hosp.openCheck", {
      channel: "takeaway",
      covers: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    for (const menuItemId of [peg.id, bottle.id]) {
      await run("hosp.addLine", { checkId, menuItemId, qty: 1, idempotencyKey: crypto.randomUUID() });
    }
    await run("hosp.fire", { checkId, idempotencyKey: crypto.randomUUID() });
    const tenderKey = crypto.randomUUID();
    await run("hosp.tender", { checkId, mop: "cash", cashGivenNu: 4000, idempotencyKey: tenderKey });
    /* Replay of the same tender must not drain twice. */
    await run("hosp.tender", { checkId, mop: "cash", cashGivenNu: 4000, idempotencyKey: tenderKey }).catch(
      (e: unknown) => {
        expect(String(e)).not.toMatch(/STOCK_SHORT/);
      },
    );
    const afterSale = await run<{ items: BoardItem[] }>("bar.board", { q: code, limit: 5 });
    expect(afterSale.items[0]?.onHandBase).toBe(CASE * BOTTLE_ML - PEG - BOTTLE_ML);

    /* Staff drink (1 peg) through the issue sheet with a manager PIN. */
    await page.goto("/bar-stock?tab=issue");
    await expect(page.getByTestId("bar-issue-panel")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("bar-issue-reason-staff_drink").click();
    await page.getByTestId(`bar-issue-sku-${code}`).click();
    const forStaff = page.getByTestId("bar-issue-for-staff");
    await forStaff.selectOption({ index: 1 });
    await page.getByTestId("bar-issue-manager-pin").fill(MANAGER_PIN);
    await page.getByTestId("bar-issue-submit").click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /Staff drink logged/ })).toBeVisible({
      timeout: 20_000,
    });
    const expectedMl = CASE * BOTTLE_ML - PEG - BOTTLE_ML - PEG;
    const afterIssue = await run<{ items: BoardItem[] }>("bar.board", { q: code, limit: 5 });
    expect(afterIssue.items[0]?.onHandBase).toBe(expectedMl);

    /* Blind count: 10 full + one open at 5/10 = 7875 ml (short vs 8190). */
    await page.goto("/bar-stock?tab=count");
    await expect(page.getByTestId("bar-count-start").or(page.getByTestId("bar-count-draft"))).toBeVisible({
      timeout: 20_000,
    });
    if (await page.getByTestId("bar-count-start").isVisible()) await page.getByTestId("bar-count-begin").click();
    const card = page.getByTestId(`bar-count-card-${code}`);
    await expect(card).toBeVisible({ timeout: 20_000 });
    await page.getByTestId(`bar-count-bottles-${code}`).fill("10");
    await page.getByTestId(`bar-count-add-open-${code}`).click();
    await expect(page.getByTestId(`bar-count-open-${code}-0`)).toBeVisible();

    const draft = await run<{ count: { id: string; lines: Array<Record<string, unknown>> } | null }>(
      "bar.count.current",
      {},
    );
    expect(draft.count, "draft count open").toBeTruthy();
    for (const line of draft.count!.lines) {
      expect(line).not.toHaveProperty("expectedBase");
      expect(line).not.toHaveProperty("varianceBase");
    }

    await page.getByTestId("bar-count-out-staff").selectOption({ label: OUT_STAFF });
    await page.getByTestId("bar-count-out-pin").fill(OUT_PIN);
    await page.getByTestId("bar-count-in-staff").selectOption({ label: IN_STAFF });
    await page.getByTestId("bar-count-in-pin").fill(IN_PIN);
    await page.getByTestId("bar-count-submit").click();
    await expect(page.getByTestId("bar-count-review")).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId(`bar-review-row-${code}`)).toContainText(/Short 10\.5 pegs/);

    await page.getByTestId("bar-count-accept").click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /Accepted/ })).toBeVisible({ timeout: 25_000 });

    const afterAccept = await run<{ items: BoardItem[] }>("bar.board", { q: code, limit: 5 });
    expect(afterAccept.items[0]?.onHandBase).toBe(10 * BOTTLE_ML + BOTTLE_ML / 2);

    /* Board: shelf + last variance pinned on the bottle. */
    await page.goto("/bar-stock?tab=board");
    const row = page.getByTestId(`bar-row-${code}`);
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`bar-row-bottles-${code}`)).toHaveText("10");
    await expect(page.getByTestId(`bar-row-variance-${code}`)).toContainText(/Short 10\.5 pegs/);
    await row.click();
    const sheet = page.getByTestId("bar-sku-sheet");
    await expect(sheet).toContainText(/Count journal/);
    await expect(sheet).toContainText(/Staff drink/);
    await expect(sheet).toContainText(/Sold/);
  });

  test("short stock refuses the settle (no sale, no drain) until a manager PIN overrides", async ({ page }) => {
    test.setTimeout(120_000);
    const { run, runRaw } = await unlockGm(page);
    const code = `E2E-GIN-${Date.now().toString(36).toUpperCase()}`;
    await run("inventory.skus.upsert", {
      code,
      name: `E2E Gin ${code.slice(-5)}`,
      category: "bar",
      baseUom: "ml",
      packUom: "bottle",
      packSize: BOTTLE_ML,
      caseSize: CASE,
      pourMl: PEG,
    });
    const bottle = await run<{ id: string }>("menu.upsert", {
      name: `${code} bottle`,
      category: "bar",
      netPrice: 2500,
      sellSize: "bottle",
      inventorySkuCode: code,
      idempotencyKey: crypto.randomUUID(),
    });
    const { checkId } = await run<{ checkId: string }>("hosp.openCheck", {
      channel: "takeaway",
      covers: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    await run("hosp.addLine", { checkId, menuItemId: bottle.id, qty: 1, idempotencyKey: crypto.randomUUID() });
    await run("hosp.fire", { checkId, idempotencyKey: crypto.randomUUID() });

    const refused = await runRaw("hosp.tender", {
      checkId,
      mop: "cash",
      cashGivenNu: 3000,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(refused.ok).toBe(false);
    expect((refused as Fail).code).toBe("STOCK_SHORT");
    const still = await run<{ items: Array<BoardItem & { oversoldSinceCount: number }> }>("bar.board", {
      includeUntracked: true,
      q: code,
      limit: 5,
    });
    expect(still.items[0]?.onHandBase, "refused settle drained nothing").toBe(0);

    const wrongPin = await runRaw("hosp.tender", {
      checkId,
      mop: "cash",
      cashGivenNu: 3000,
      stockOverridePin: "0000",
      idempotencyKey: crypto.randomUUID(),
    });
    expect(wrongPin.ok).toBe(false);

    await run("hosp.tender", {
      checkId,
      mop: "cash",
      cashGivenNu: 3000,
      stockOverridePin: MANAGER_PIN,
      idempotencyKey: crypto.randomUUID(),
    });
    const after = await run<{ items: Array<BoardItem & { oversoldSinceCount: number }> }>("bar.board", {
      includeUntracked: true,
      q: code,
      limit: 5,
    });
    expect(after.items[0]?.onHandBase).toBe(-BOTTLE_ML);
    expect(after.items[0]?.oversoldSinceCount).toBe(1);
  });
});

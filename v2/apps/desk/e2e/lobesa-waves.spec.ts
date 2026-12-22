/**
 * Lobesa training waves: server rate cards + per-card meal costs + agent link,
 * and bill-wise agent receipts.
 *
 * - "desk reads" opens Rates / Agents against the unlocked property and only
 *   reads (GET snapshots, open bills). It never posts.
 * - "throwaway mutations" posts cards, meal costs, an agent link and an
 *   on-account receipt, and runs ONLY when E2E_THROWAWAY_PROPERTY_ID names a
 *   `demo-hotel` / `e2e-*` property. Real hotels are refused.
 * Does not flip V2_DESK_CUTOVER.
 */
import { test, expect } from "@playwright/test";
import { mintGmTokenFor, readDeskBearer, unlockKarma } from "./helpers/unlock-staff";

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";

type CommandResult<T> = { ok: true; data: T } | { ok: false; error: string };

test.describe("Lobesa waves · desk reads", () => {
  test("Rates shows server cards with meal costs; agent dossier shows bill-wise receipt", async ({ page }) => {
    await unlockKarma(page);
    const bearer = await readDeskBearer(page);

    const snap = await page.request.get(`${API}/v1/rate-cards`, {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    expect(snap.ok()).toBeTruthy();
    const body = (await snap.json()) as {
      ok: boolean;
      cards: { id: string; code: string; mealCosts: Record<string, number | null> }[];
      propertyMealRates: { cp: number; map: number; ap: number };
    };
    expect(body.ok).toBe(true);
    expect(body.propertyMealRates).toBeTruthy();

    await page.goto("/rates");
    await expect(page.getByText(/Rate cards could not load/i)).toHaveCount(0);
    if (body.cards.length > 0) {
      await expect(page.getByText(/Meal costs per guest/i).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByLabel(/Breakfast/i).first()).toBeVisible();
    } else {
      await expect(page.getByText(/No room types yet|No rate cards/i).first()).toBeVisible({ timeout: 20_000 });
    }

    await page.goto("/agents");
    await page.getByRole("button", { name: "Directory", exact: true }).click();
    const firstAgent = page.locator('[data-testid="agent-open-dossier"]:visible').first();
    await firstAgent.waitFor({ state: "visible", timeout: 20_000 }).catch(() => undefined);
    if ((await firstAgent.count()) === 0) {
      test.info().annotations.push({ type: "note", description: "No agents on this property — receipt panel not reachable" });
      return;
    }
    await firstAgent.click();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.getByText(/Receive payment · bill-wise/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Loading open bills/i)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(/Open bills failed to load/i)).toHaveCount(0);
    await expect(
      page.getByText(/No open bills — a receipt now goes fully on account/i).or(page.getByLabel(/^Apply to /).first()),
    ).toBeVisible();
  });
});

test.describe("Lobesa waves · throwaway mutations", () => {
  const propertyId = process.env.E2E_THROWAWAY_PROPERTY_ID?.trim() ?? "";

  test("card + meal costs + agent link + on-account receipt are idempotent", async ({ request }) => {
    test.skip(!propertyId, "Set E2E_THROWAWAY_PROPERTY_ID to a demo-hotel / e2e-* property to run");

    const hotels = await request.get(`${API}/v1/auth/hotels`);
    expect(hotels.ok()).toBeTruthy();
    const list = ((await hotels.json()) as { hotels?: { id: string; slug: string }[] }).hotels ?? [];
    const target = list.find((h) => h.id === propertyId);
    expect(target, "throwaway property must exist").toBeTruthy();
    expect(
      target!.slug === "demo-hotel" || target!.slug.startsWith("e2e-"),
      `refusing to mutate real property ${target!.slug}`,
    ).toBe(true);

    const auth = { Authorization: `Bearer ${mintGmTokenFor(propertyId)}` };
    const actor = {
      staffId: "3812d45d-606c-4e3b-a70f-7dbbbcc11173",
      role: "gm",
      propertyId,
      tenantId: propertyId,
    };
    const run = async <T>(command: string, input: Record<string, unknown>): Promise<CommandResult<T>> => {
      const res = await request.post(`${API}/v1/command`, {
        headers: auth,
        data: { command, input: { ...input, propertyId }, actor },
      });
      return (await res.json()) as CommandResult<T>;
    };

    const code = `E2E${Date.now().toString(36).toUpperCase()}`;
    const createKey = crypto.randomUUID();
    const created = await run<{ cards: { id: string; code: string }[] }>("rates.cardCreate", {
      code,
      name: `E2E card ${code}`,
      kind: "custom",
      idempotencyKey: createKey,
    });
    expect(created.ok, JSON.stringify(created)).toBe(true);
    const replay = await run<{ cards: { id: string; code: string }[] }>("rates.cardCreate", {
      code,
      name: `E2E card ${code}`,
      kind: "custom",
      idempotencyKey: createKey,
    });
    expect(replay.ok, "same idempotency key replays, never duplicates").toBe(true);
    if (!created.ok) return;
    const card = created.data.cards.find((c) => c.code === code);
    expect(card).toBeTruthy();

    const meals = await run<{ cards: { id: string; mealCosts: Record<string, number | null> }[] }>(
      "rates.cardUpdate",
      {
        rateCardId: card!.id,
        mealCosts: { breakfastAdult: 400, lunchAdult: 600, dinnerAdult: 700 },
        idempotencyKey: crypto.randomUUID(),
      },
    );
    expect(meals.ok, JSON.stringify(meals)).toBe(true);
    if (meals.ok) {
      const saved = meals.data.cards.find((c) => c.id === card!.id);
      expect(saved?.mealCosts.breakfastAdult).toBe(400);
      expect(saved?.mealCosts.dinnerAdult).toBe(700);
    }

    const agentId = process.env.E2E_THROWAWAY_AGENT_ID?.trim() ?? "";
    test.skip(!agentId, "Set E2E_THROWAWAY_AGENT_ID (an agent on the throwaway property) for link/receipt checks");

    const link = await run("rates.cardAssignAgent", {
      agentId,
      rateCardId: card!.id,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(link.ok, JSON.stringify(link)).toBe(true);

    const receiptKey = crypto.randomUUID();
    const receipt = {
      agentId,
      amount: 1000,
      tdsAmount: 0,
      channel: "Cash",
      referenceNo: `E2E-${code}`,
      receivedDate: null,
      notes: "e2e on-account receipt",
      allocations: [],
      idempotencyKey: receiptKey,
    };
    const first = await run<{ voucherId: string; onAccount: number }>("agents.recordPayment", receipt);
    expect(first.ok, JSON.stringify(first)).toBe(true);
    const again = await run<{ voucherId: string; onAccount: number }>("agents.recordPayment", receipt);
    expect(again.ok).toBe(true);
    if (first.ok && again.ok) {
      expect(again.data.voucherId).toBe(first.data.voucherId);
      expect(first.data.onAccount).toBe(1000);
    }
  });
});

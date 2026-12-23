/**
 * FastBook is agent-first: Agent is the default profile, booking without a tour operator is
 * blocked, and a brand-new agency can be registered + rate-carded without leaving FastBook.
 * Runs on the seed-archive e2e property; the agent is E2E-REG- prefixed and removed after.
 * Keeps PUBLIC (no link row) and never submits a booking so cleanup can drop the agent.
 */
import { test, expect, type Page } from "@playwright/test";
import { mintGmTokenFor } from "./helpers/unlock-staff";

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";
const SEED_PROPERTY = {
  id: process.env.E2E_REGISTRY_PROPERTY_ID?.trim() || "c22c44c1-547c-4351-b1ec-608f6590e340",
  slug: "pelbu-suites-olakha",
  name: "Pelbu Suites (seed archive)",
};

const stamp = Date.now().toString(36).toUpperCase();
const agency = `E2E-REG-${stamp} Tours`;

async function openDesk(page: Page): Promise<void> {
  const token = mintGmTokenFor(SEED_PROPERTY.id);
  await page.addInitScript(
    (args: { token: string; property: typeof SEED_PROPERTY }) => {
      localStorage.setItem("hos_hotel_onboarded", "true");
      localStorage.setItem("hos_hotel_onboard_dismissed", "true");
      localStorage.setItem("hos_staff_tour_completed", "true");
      localStorage.setItem("hos.v2.propertyId", args.property.id);
      localStorage.setItem("hos.v2.propertySlug", args.property.slug);
      localStorage.setItem("hos_desk_role", "gm");
      sessionStorage.setItem("hos.v2.hotel.token", args.token);
      sessionStorage.setItem("hos.v2.hotel.property", JSON.stringify(args.property));
      sessionStorage.setItem("hos.v2.desk.token", args.token);
      sessionStorage.setItem(
        "hos.v2.desk.staff",
        JSON.stringify({ id: "e2e", fullName: "E2E GM", deskRole: "gm", employeeCode: null }),
      );
      sessionStorage.setItem("hos.v2.desk.property", JSON.stringify(args.property));
    },
    { token, property: SEED_PROPERTY },
  );
  await page.goto("/desk");
  const wizardClose = page.getByRole("button", { name: "Close wizard" });
  if (await wizardClose.isVisible().catch(() => false)) await wizardClose.click();
}

async function cleanup(request: import("@playwright/test").APIRequestContext): Promise<void> {
  const res = await request.post(`${API}/v1/auth/e2e/registry-cleanup`);
  expect(res.ok(), await res.text()).toBeTruthy();
}

test.describe.serial("FastBook · agent first + inline add agent", () => {
  test.beforeAll(async ({ request }) => {
    await cleanup(request);
  });

  test.afterAll(async ({ request }) => {
    await cleanup(request);
  });

  test("Agent is default, empty agent blocks booking, new agency is added and selected", async ({ page }) => {
    test.setTimeout(120_000);
    await openDesk(page);

    await page.getByRole("button", { name: /Fast Book/i }).first().click();
    await expect(page.getByTestId("fast-book-guest-name")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: /^Agent$/ })).toHaveAttribute("data-active", "true");

    await page.getByTestId("fast-book-guest-name").fill(`FB Agent ${stamp}`);
    await page.getByTestId("fast-book-submit").click();
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: "Select or add a tour operator" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("fast-book-agent")).toBeFocused();

    await page.getByTestId("fast-book-agent").fill(agency);
    const addRow = page.getByTestId("fast-book-agent-add");
    await expect(addRow).toContainText(agency);
    await addRow.click();

    const panel = page.getByTestId("fast-book-agent-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("fast-book-agent-name")).toHaveValue(agency);
    /* The sheet underneath must stay open while the panel is up. */
    await expect(page.getByTestId("fast-book-guest-name")).toBeAttached();

    await panel.getByLabel("Phone").fill(`17${String(Date.now()).slice(-6)}`);
    await panel.getByTestId("fast-book-agent-save").click();
    const force = panel.getByTestId("fast-book-agent-force");
    const rate = panel.getByTestId("fast-book-agent-rate");
    await expect(rate.or(force)).toBeVisible({ timeout: 20_000 });
    if (await force.isVisible()) await force.click();
    await expect(rate).toBeVisible({ timeout: 20_000 });

    await panel.getByTestId("fast-book-agent-rate-apply").click();
    await expect(panel).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId("fast-book-agent")).toHaveValue(new RegExp(stamp));

    /* Walk-in still one click away. */
    await page.getByRole("button", { name: /^Walk-in$/ }).click();
    await expect(page.getByTestId("fast-book-agent")).toHaveCount(0);
    await page.getByRole("button", { name: /^Agent$/ }).click();
    await expect(page.getByTestId("fast-book-agent")).toHaveValue(new RegExp(stamp));
  });
});

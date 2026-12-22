/**
 * National partner registry: hotel submits a guide → uploads photo + licence →
 * Innora SuperAdmin verifies → hotel sees the Verified badge.
 * Runs against the seed-archive e2e property only; fixtures are prefixed E2E-REG- and removed after.
 */
import { test, expect, type Page } from "@playwright/test";
import { mintGmTokenFor } from "./helpers/unlock-staff";

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";
const SEED_PROPERTY = {
  id: process.env.E2E_REGISTRY_PROPERTY_ID?.trim() || "c22c44c1-547c-4351-b1ec-608f6590e340",
  slug: "pelbu-suites-olakha",
  name: "Pelbu Suites (seed archive)",
};
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const stamp = Date.now().toString(36).toUpperCase();
const guideName = `E2E-REG-${stamp} Guide`;
const licence = `E2EREG${stamp}`;
const phone = `17${String(Date.now()).slice(-6)}`;

async function openHotelRegistry(page: Page): Promise<void> {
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
  await page.goto("/registry");
  const wizardClose = page.getByRole("button", { name: "Close wizard" });
  if (await wizardClose.isVisible().catch(() => false)) await wizardClose.click();
  await page.getByRole("tab", { name: "Guides" }).click();
}

async function cleanup(request: import("@playwright/test").APIRequestContext): Promise<void> {
  const res = await request.post(`${API}/v1/auth/e2e/registry-cleanup`);
  expect(res.ok(), await res.text()).toBeTruthy();
}

test.describe.serial("Partner registry · submit → verify → badge", () => {
  test.beforeAll(async ({ request }) => {
    await cleanup(request);
  });

  test.afterAll(async ({ request }) => {
    await cleanup(request);
  });

  test("hotel submits a guide with photo + licence; Innora verifies; hotel sees Verified", async ({ page, browser }) => {
    test.setTimeout(150_000);

    await openHotelRegistry(page);
    await page.getByTestId("registry-add-open").click();
    const panel = page.getByTestId("registry-add-panel");
    await expect(panel).toBeVisible();
    await panel.getByTestId("registry-field-name").fill(guideName);
    await panel.getByTestId("registry-field-license").fill(licence);
    await panel.getByTestId("registry-field-phone").fill(phone);
    const submit = panel.getByTestId("registry-add-submit");
    await submit.dblclick();

    const force = page.getByTestId("registry-add-force");
    const sent = page.locator("[data-sonner-toast]").filter({ hasText: /sent to Innora for verification/ });
    await expect(sent.or(force)).toBeVisible({ timeout: 20_000 });
    if (await force.isVisible()) await force.click();
    await expect(sent).toHaveCount(1, { timeout: 20_000 });
    await expect(panel).toBeHidden();

    const row = page.getByTestId("registry-row").filter({ hasText: guideName });
    await expect(row).toHaveCount(1, { timeout: 15_000 });
    await expect(row.getByTestId("registry-badge-unverified")).toBeVisible();
    await expect(row.getByText("At this hotel")).toBeVisible();

    for (const kind of ["photo", "license"] as const) {
      await row.getByTestId("registry-doc-kind").selectOption(kind);
      await row.getByTestId("registry-doc-input").setInputFiles({
        name: `${kind}.png`,
        mimeType: "image/png",
        buffer: PNG_1PX,
      });
      await expect(
        page.locator("[data-sonner-toast]").filter({ hasText: kind === "photo" ? /Photo uploaded/ : /Licence uploaded/ }),
      ).toHaveCount(1, { timeout: 20_000 });
    }

    const platform = await page.request.post(`${API}/v1/auth/e2e/platform`);
    expect(platform.ok(), await platform.text()).toBeTruthy();
    const { token: platformToken } = (await platform.json()) as { token: string };

    const saContext = await browser.newContext();
    const sa = await saContext.newPage();
    await sa.addInitScript((t: string) => sessionStorage.setItem("hos.platformAdminJwt", t), platformToken);
    await sa.goto("/superadmin");
    await expect(sa.getByTestId("sa-registry")).toBeVisible({ timeout: 20_000 });
    await sa.getByTestId("sa-registry-search").fill(guideName);
    const saRow = sa.getByTestId("sa-registry-row").filter({ hasText: guideName });
    await expect(saRow).toHaveCount(1, { timeout: 15_000 });
    await saRow.click();
    const verify = sa.getByTestId("sa-verify");
    await expect(verify).toBeEnabled({ timeout: 15_000 });
    await verify.click();
    await expect(
      sa.locator("[data-sonner-toast]").filter({ hasText: /now Verified for every hotel/ }),
    ).toHaveCount(1, { timeout: 20_000 });
    await expect(sa.getByTestId("sa-registry-editor").getByTestId("registry-badge-verified")).toBeVisible();
    await saContext.close();

    await page.reload();
    await page.getByRole("tab", { name: "Guides" }).click();
    await page.getByTestId("registry-search").fill(guideName);
    const verifiedRow = page.getByTestId("registry-row").filter({ hasText: guideName });
    await expect(verifiedRow.getByTestId("registry-badge-verified")).toBeVisible({ timeout: 15_000 });
  });
});

/**
 * StayHub · Trip & Diet → server → Print Studio source of truth.
 * Fast Book a FIT, capture guide / arrival / diet / pax in StayHub, then prove the API
 * persisted it on the booking and that the stay's POS consumption endpoint answers.
 */
import { test, expect } from "@playwright/test";
import { E2E_DEMO_PROPERTY, pickSellableRoomType, readDeskBearer, unlockKarma } from "./helpers/unlock-staff";

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";
const PROPERTY_ID = E2E_DEMO_PROPERTY.id;

type ApiBooking = {
  id: string;
  guestName: string;
  adults?: number | null;
  logistics?: {
    guideName: string | null;
    arrivalTime: string | null;
    dietTags: string[];
    allergyNote: string | null;
  } | null;
};

test("StayHub Trip & Diet persists to the booking and F&B consumed loads", async ({ page, request }) => {
  const guest = `TRIP E2E ${Date.now().toString(36)}`;
  const apiHosts = new Set<string>();
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname.startsWith("/v1/")) apiHosts.add(url.hostname);
  });
  await unlockKarma(page);

  /* Fail closed before any write: this spec books a stay and must never hit a live API. */
  const nonLocal = [...apiHosts].filter((h) => h !== "127.0.0.1" && h !== "localhost");
  expect(apiHosts.size, "desk made no /v1 calls — cannot prove a local API").toBeGreaterThan(0);
  expect(nonLocal, `desk API is not local (${nonLocal.join(", ")}) — check apps/desk/.env.local VITE_API_URL`).toEqual([]);

  await page.getByRole("button", { name: /Fast Book/i }).first().click();
  await page.getByTestId("fast-book-guest-name").fill(guest);
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 60 + Math.floor(Math.random() * 40));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 2);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  await page.getByLabel("Check-in", { exact: true }).fill(ymd(start));
  await page.getByLabel("Check-out", { exact: true }).fill(ymd(end));
  await pickSellableRoomType(page);
  const submit = page.getByTestId("fast-book-submit");
  await expect(submit).toBeEnabled({ timeout: 10_000 });
  await submit.click({ force: true });
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: /Booking confirmed|Hold reserved/i }).first(),
  ).toBeVisible({ timeout: 60_000 });

  const tripTab = page.getByTestId("stayhub-tab-trip");
  await expect(tripTab).toBeVisible({ timeout: 15_000 });
  await tripTab.evaluate((el: HTMLElement) => el.click());
  await expect(page.getByTestId("stayhub-trip-panel")).toBeVisible();

  await page.getByTestId("stayhub-trip-guide").fill("Karma Dorji");
  await page.getByTestId("stayhub-trip-guide").press("Escape");
  await page.getByTestId("stayhub-trip-arrival-time").fill("14:30");
  await page.getByTestId("stayhub-trip-adults").fill("3");
  await page.getByRole("button", { name: "Vegetarian", exact: true }).click();
  await page.getByRole("button", { name: "Nut allergy", exact: true }).click();

  const save = page.getByTestId("stayhub-trip-save");
  await expect(save).toBeEnabled({ timeout: 30_000 });
  await save.click();
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: /Trip & diet saved/i }).first(),
  ).toBeVisible({ timeout: 20_000 });

  const bearer = await readDeskBearer(page);
  const propertyId = (await page.evaluate(() => localStorage.getItem("hos.v2.propertyId"))) || PROPERTY_ID;
  const res = await request.get(`${API}/v1/reservations?propertyId=${propertyId}`, {
    headers: { Authorization: `Bearer ${bearer}` },
  });
  expect(res.ok(), `reservations HTTP ${res.status()}`).toBeTruthy();
  const body = (await res.json()) as { bookings: ApiBooking[] };
  const booking = body.bookings.find((b) => b.guestName === guest);
  expect(booking, "booked stay not returned by API").toBeTruthy();
  expect(booking?.adults).toBe(3);
  expect(booking?.logistics?.guideName).toBe("Karma Dorji");
  expect(booking?.logistics?.arrivalTime).toBe("14:30");
  expect(booking?.logistics?.dietTags).toEqual(["nut_allergy", "vegetarian"]);

  const fnb = await request.post(`${API}/v1/command`, {
    headers: { Authorization: `Bearer ${bearer}` },
    data: {
      command: "pos.ordersForBooking",
      input: { propertyId, bookingId: booking!.id },
      actor: { staffId: "00000000-0000-4000-8000-0000000000aa", role: "fo_manager", propertyId, tenantId: propertyId },
    },
  });
  const fnbBody = (await fnb.json()) as { ok: boolean; data?: { orders: unknown[] }; error?: string };
  expect(fnbBody.ok, fnbBody.error ?? "pos.ordersForBooking failed").toBeTruthy();
  expect(Array.isArray(fnbBody.data?.orders)).toBeTruthy();
});

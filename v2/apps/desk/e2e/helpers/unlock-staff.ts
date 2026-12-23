/**
 * Desk unlock for Playwright FO / StayHub journeys.
 *
 * Live droplet API rejects synthetic local-demo tokens. Mint a desk JWT with
 * DESK_JWT_SECRET (from apps/api/.env) so /v1/command accepts money paths.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** FO specs write bookings, folios and payments — only these tenants may ever be targeted. */
export function isE2eSafeSlug(slug: string): boolean {
  const s = slug.trim().toLowerCase();
  return s === "demo-hotel" || s.startsWith("e2e-");
}

export const E2E_DEMO_PROPERTY = {
  id: process.env.E2E_DEMO_PROPERTY_ID?.trim() || "",
  slug: process.env.E2E_DEMO_PROPERTY_SLUG?.trim() || "demo-hotel",
  name: process.env.E2E_DEMO_PROPERTY_NAME?.trim() || "Demo Hotel",
} as const;

function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

type DeskProperty = {
  id: string;
  slug: string;
  name: string;
};

type StaffKey = "karma" | "ugyen" | "deki" | "tshering" | "tenzin";

type UnlockOpts = {
  ready: () => Promise<void>;
  waitLiveSync?: boolean;
  homePath?: string;
};

const API = process.env.VITE_API_URL || "http://127.0.0.1:4200";

const STAFF_PRESETS: Record<
  StaffKey,
  {
    staffId: string;
    fullName: string;
    deskRole: string;
    homeRoute: string;
    pin: string;
  }
> = {
  karma: {
    staffId: "b2381f84-898a-412e-8a21-8612d40ba7b9",
    fullName: "Choki Wangmo",
    deskRole: "fo",
    homeRoute: "/desk",
    pin: "1234",
  },
  ugyen: {
    staffId: "3812d45d-606c-4e3b-a70f-7dbbbcc11173",
    fullName: "Meg Raj",
    deskRole: "gm",
    homeRoute: "/night-audit",
    pin: "4567",
  },
  deki: {
    staffId: "b2381f84-898a-412e-8a21-8612d40ba7b9",
    fullName: "Choki Wangmo",
    deskRole: "cashier",
    homeRoute: "/pos",
    pin: "2345",
  },
  tshering: {
    staffId: "49ed3b54-36a9-491a-86c8-dc806d1c3bfd",
    fullName: "Rigzang",
    deskRole: "hk",
    homeRoute: "/housekeeping",
    pin: "3456",
  },
  tenzin: {
    staffId: "3812d45d-606c-4e3b-a70f-7dbbbcc11173",
    fullName: "Meg Raj",
    deskRole: "gm",
    homeRoute: "/owner",
    pin: "9999",
  },
};

function loadJwtSecret(): string {
  if (process.env.DESK_JWT_SECRET?.trim()) return process.env.DESK_JWT_SECRET.trim();
  const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../api");
  for (const name of [".env", ".env.local"]) {
    try {
      const raw = readFileSync(resolve(apiDir, name), "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const m = /^DESK_JWT_SECRET=(.*)$/.exec(line.trim());
        if (m) return m[1].trim().replace(/^["']|["']$/g, "");
      }
    } catch {
      /* try next */
    }
  }
  throw new Error("DESK_JWT_SECRET required for StayHub e2e against live API");
}

function issueDeskToken(input: {
  staffId: string;
  fullName: string;
  deskRole: string;
  propertyId: string;
  homeRoute: string;
}): string {
  const secret = loadJwtSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: input.staffId,
    propertyId: input.propertyId,
    role: "staff" as const,
    staffId: input.staffId,
    staffName: input.fullName,
    deskRole: input.deskRole,
    homeRoute: input.homeRoute,
    iat: nowSec,
    exp: nowSec + 28_800,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/** GM desk JWT for one explicitly named property (throwaway e2e tenants only). */
export function mintGmTokenFor(propertyId: string): string {
  const preset = STAFF_PRESETS.ugyen;
  return issueDeskToken({
    staffId: preset.staffId,
    fullName: preset.fullName,
    deskRole: preset.deskRole,
    propertyId,
    homeRoute: preset.homeRoute,
  });
}

async function resolveE2eProperty(request: APIRequestContext): Promise<DeskProperty> {
  if (!isLoopbackHost(new URL(API).hostname)) {
    throw new Error(`VITE_API_URL ${API} is not local — FO specs only run against 127.0.0.1:4200`);
  }
  if (!isE2eSafeSlug(E2E_DEMO_PROPERTY.slug)) {
    throw new Error(
      `E2E_DEMO_PROPERTY_SLUG "${E2E_DEMO_PROPERTY.slug}" is not demo-hotel or e2e-* — refusing to run FO specs on a real property`,
    );
  }
  const res = await request.get(`${API}/v1/auth/hotels`);
  if (!res.ok()) {
    throw new Error(`GET ${API}/v1/auth/hotels → HTTP ${res.status()}; cannot resolve the e2e property`);
  }
  const body = (await res.json()) as { hotels?: Array<{ id: string; slug: string; name: string }> };
  const realTenants = (body.hotels ?? []).filter((h) => !isE2eSafeSlug(h.slug));
  if (realTenants.length > 0) {
    throw new Error(
      `API at ${API} is connected to a database with real properties (${realTenants
        .slice(0, 3)
        .map((h) => h.slug)
        .join(", ")}${realTenants.length > 3 ? ", …" : ""}) — FO e2e needs a test database holding only demo-hotel / e2e-*`,
    );
  }
  const match = (body.hotels ?? []).find(
    (h) =>
      h.slug === E2E_DEMO_PROPERTY.slug && (!E2E_DEMO_PROPERTY.id || h.id === E2E_DEMO_PROPERTY.id),
  );
  if (!match) {
    throw new Error(
      `E2E property "${E2E_DEMO_PROPERTY.slug}"${E2E_DEMO_PROPERTY.id ? ` (${E2E_DEMO_PROPERTY.id})` : ""} not found at ${API}`,
    );
  }
  return { id: match.id, slug: match.slug, name: match.name };
}

export async function unlockStaff(
  page: Page,
  staffKey: StaffKey,
  _pin: string,
  opts: UnlockOpts,
): Promise<void> {
  const property = await resolveE2eProperty(page.request);
  const preset = STAFF_PRESETS[staffKey];
  const home = opts.homePath || preset.homeRoute;
  const token = issueDeskToken({
    staffId: preset.staffId,
    fullName: preset.fullName,
    deskRole: preset.deskRole,
    propertyId: property.id,
    homeRoute: home,
  });

  await page.addInitScript(
    (args: {
      property: DeskProperty;
      token: string;
      staff: {
        id: string;
        fullName: string;
        deskRole: string;
        employeeCode: string | null;
      };
    }) => {
      localStorage.setItem("hos_hotel_onboarded", "true");
      localStorage.setItem("hos_hotel_onboard_dismissed", "true");
      localStorage.setItem("hos_staff_tour_completed", "true");
      localStorage.setItem("hos.v2.propertyId", args.property.id);
      localStorage.setItem("hos.v2.propertySlug", args.property.slug);
      localStorage.setItem("hos_desk_role", args.staff.deskRole);
      sessionStorage.setItem("hos.v2.hotel.token", args.token);
      sessionStorage.setItem("hos.v2.hotel.property", JSON.stringify(args.property));
      sessionStorage.setItem("hos.v2.desk.token", args.token);
      sessionStorage.setItem("hos.v2.desk.staff", JSON.stringify(args.staff));
      sessionStorage.setItem("hos.v2.desk.property", JSON.stringify(args.property));
    },
    {
      property,
      token,
      staff: {
        id: preset.staffId,
        fullName: preset.fullName,
        deskRole: preset.deskRole,
        employeeCode: null,
      },
    },
  );

  const apiHosts = new Set<string>();
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname.startsWith("/v1/")) apiHosts.add(url.host);
  });

  await page.goto(home);

  const wizardClose = page.getByRole("button", { name: "Close wizard" });
  if (await wizardClose.isVisible().catch(() => false)) {
    await wizardClose.click();
  }

  await opts.ready();

  /* Fail closed before any spec write: desk must hit a local API and stay on the e2e tenant. */
  const hosts = [...apiHosts];
  if (hosts.length === 0) throw new Error("Desk made no /v1 calls during unlock — cannot prove a local API");
  const remote = hosts.filter((h) => !isLoopbackHost(new URL(`http://${h}`).hostname));
  if (remote.length > 0) {
    throw new Error(
      `Desk API is not local (${remote.join(", ")}) — set VITE_API_URL=http://127.0.0.1:4200 in apps/desk/.env.local and restart :5174`,
    );
  }
  const activeProperty = await page.evaluate(() => localStorage.getItem("hos.v2.propertyId"));
  if (activeProperty !== property.id) {
    throw new Error(`Desk switched property to ${activeProperty ?? "none"}; expected e2e tenant ${property.slug}`);
  }

  await page
    .locator("[data-sonner-toast]")
    .filter({ hasText: /Welcome|hydrated/i })
    .first()
    .waitFor({ state: "hidden", timeout: 8_000 })
    .catch(() => undefined);

  if (opts.waitLiveSync !== false) {
    await expect
      .poll(
        async () => page.getByTitle(/Live sync/i).getAttribute("data-glow"),
        { timeout: 20_000 },
      )
      .not.toBe("ruby");
    await page.waitForTimeout(1_200);
  }
}

/** Staff JWT from the unlocked page session — for API command calls. */
export async function readDeskBearer(page: Page): Promise<string> {
  const token = await page.evaluate(() => sessionStorage.getItem("hos.v2.desk.token"));
  if (!token) throw new Error("Missing hos.v2.desk.token after unlock");
  return token;
}

/** Prefer Deluxe King; fall back to first room-type chip. */
export async function pickSellableRoomType(page: Page): Promise<void> {
  const preferred = page
    .getByRole("button", { name: /Deluxe King|Executive King/i })
    .first();
  if (await preferred.isVisible().catch(() => false)) {
    await preferred.click();
    return;
  }
  const anyType = page
    .locator('[role="dialog"] button')
    .filter({ hasText: /King|Twin|Suite|Deluxe|Executive/i })
    .first();
  await expect(anyType).toBeVisible({ timeout: 15_000 });
  await anyType.click();
}

export async function unlockKarma(page: Page): Promise<void> {
  await unlockStaff(page, "karma", "1234", {
    ready: async () => {
      await expect(page.getByRole("button", { name: /Fast Book/i }).first()).toBeVisible({
        timeout: 20_000,
      });
    },
  });
}

export async function unlockAuditor(page: Page): Promise<void> {
  await unlockStaff(page, "ugyen", "4567", {
    waitLiveSync: false,
    ready: async () => {
      await expect(page.getByTestId("night-audit-run")).toBeVisible({
        timeout: 25_000,
      });
    },
  });
}

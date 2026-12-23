import { API_BASE, DEV_PROPERTY_ID } from "./api";
import { activeBearer, readHotelToken } from "./auth-session";

/** Local Vite UAT when API has no DATABASE_URL — not for production. */
export const LOCAL_DEMO_PROPERTY: AuthProperty = {
  id: DEV_PROPERTY_ID,
  slug: "demo-hotel",
  name: "Demo Hotel",
};

/** Local Vite UAT — same department defaults as live hotels. */
const LOCAL_DEMO_PINS: ReadonlyArray<{
  staffId: string;
  pin: string;
  fullName: string;
  deskRole: string;
  homeRoute: string;
  employeeCode: string;
}> = [
  {
    staffId: "dept-res",
    pin: "9999",
    fullName: "Reservation",
    deskRole: "reservations",
    homeRoute: "/reservations",
    employeeCode: "DEPT-RES",
  },
  {
    staffId: "dept-fo",
    pin: "1111",
    fullName: "Karma Dorji",
    deskRole: "fo_manager",
    homeRoute: "/desk",
    employeeCode: "DEPT-FO",
  },
  {
    staffId: "dept-fnb",
    pin: "2222",
    fullName: "F&B",
    deskRole: "fnb",
    homeRoute: "/pos?bare=1",
    employeeCode: "DEPT-FNB",
  },
  {
    staffId: "dept-hk",
    pin: "3333",
    fullName: "Housekeeping",
    deskRole: "hk",
    homeRoute: "/housekeeping",
    employeeCode: "DEPT-HK",
  },
  {
    staffId: "dept-kit",
    pin: "4444",
    fullName: "Kitchen",
    deskRole: "kitchen",
    homeRoute: "/kds",
    employeeCode: "DEPT-KIT",
  },
  {
    staffId: "dept-acc",
    pin: "5555",
    fullName: "Accounts",
    deskRole: "accountant",
    homeRoute: "/finance",
    employeeCode: "DEPT-ACC",
  },
  {
    staffId: "dept-own",
    pin: "0000",
    fullName: "Owner",
    deskRole: "owner",
    homeRoute: "/owner",
    employeeCode: "DEPT-OWN",
  },
  {
    staffId: "dept-adm",
    pin: "8888",
    fullName: "Property Admin",
    deskRole: "admin",
    homeRoute: "/desk",
    employeeCode: "DEPT-ADM",
  },
];

/** Explicit opt-in only — never silently substitute Demo Hotel for Pelbu. */
function isLocalDemoAuthEnabled(): boolean {
  return (
    Boolean(import.meta.env.DEV) &&
    String(import.meta.env.VITE_ALLOW_LOCAL_DEMO_AUTH ?? "") === "1"
  );
}

/** Live desk hotels — drop seed/demo shells from the picker. */
export function filterDeskProperties(list: AuthProperty[]): AuthProperty[] {
  const live = list.filter((p) => {
    const slug = p.slug.toLowerCase();
    const name = p.name.toLowerCase();
    if (slug === "demo-hotel" || name === "demo" || name === "demo hotel") return false;
    if (slug.includes("seed") || name.includes("seed archive")) return false;
    if (p.id === DEV_PROPERTY_ID) return false;
    return true;
  });
  if (live.length > 0) return live;
  return list;
}

export function preferLiveProperty(list: AuthProperty[], hinted?: AuthProperty | null): AuthProperty {
  const ranked = filterDeskProperties(list);
  const pool = ranked.length > 0 ? ranked : list;
  const hintId = hinted?.id;
  if (hintId && pool.some((p) => p.id === hintId)) {
    const hit = pool.find((p) => p.id === hintId);
    if (hit && hit.slug !== "demo-hotel" && hit.id !== DEV_PROPERTY_ID) return hit;
  }
  return [...pool].sort((a, b) => a.name.localeCompare(b.name))[0]!;
}

export type AuthProperty = {
  id: string;
  slug: string;
  name: string;
  organization_id?: string;
  /** FO room inventory count — 0 opens setup wizard. */
  roomCount?: number;
};

export type AuthStaff = {
  id: string;
  fullName: string;
  employeeCode: string | null;
  deskRole: string | null;
  homeRoute: string;
  pinSet: boolean;
  pinResetRequired: boolean;
};

export type PublicHotel = {
  id: string;
  slug: string;
  name: string;
  gateEnabled: boolean;
  hint: string | null;
};

function authHeaders(extra?: HeadersInit): HeadersInit {
  const token = activeBearer();
  return {
    ...(extra ?? {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function fetchPublicHotels(signal?: AbortSignal): Promise<PublicHotel[]> {
  const res = await fetch(`${API_BASE}/v1/auth/hotels`, { signal });
  const data = (await res.json()) as { ok?: boolean; hotels?: PublicHotel[]; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || "Could not load hotels");
  return data.hotels ?? [];
}

export async function unlockHotelDesk(input: {
  propertySlug: string;
  deskCode: string;
}): Promise<
  | { ok: true; token: string; property: AuthProperty; homeRoute: string }
  | { ok: false; error: string }
> {
  const res = await fetch(`${API_BASE}/v1/auth/hotel/unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.error ?? data.message ?? "Unlock failed") };
  }
  return {
    ok: true,
    token: String(data.token),
    homeRoute: String(data.homeRoute ?? "/pin"),
    property: data.property as AuthProperty,
  };
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(
      res.ok
        ? "Server returned non-JSON"
        : `Server error ${res.status} (not JSON — check API / proxy)`,
    );
  }
}

/** Map machine auth codes to desk-safe copy (never show DATABASE_REQUIRED raw). */
export function humanizeAuthError(error: string): string {
  const e = error.trim();
  const key = e.toUpperCase();
  if (key === "DATABASE_REQUIRED" || key.includes("DATABASE_REQUIRED")) {
    return "Desk cannot reach the hotel database. Retry in a moment, or sign in via Hotel desk.";
  }
  if (key === "SUPABASE_ANON_KEY NOT CONFIGURED" || e.includes("SUPABASE_ANON_KEY")) {
    return "Sign-in service is not configured on this server.";
  }
  if (/auth unreachable/i.test(e)) {
    return "Sign-in service is temporarily unreachable. Retry in a moment.";
  }
  if (/failed to fetch|networkerror|load failed/i.test(e)) {
    return "Cannot reach the desk API. Check your connection and retry.";
  }
  if (/incorrect email or password/i.test(e)) {
    return "Incorrect email or password.";
  }
  if (/no hotel os access/i.test(e)) {
    return "No Hotel OS access for this account. Ask your hotel or agency admin to grant access.";
  }
  return e;
}

export type UnifiedLoginResult =
  | {
      ok: true;
      kind: "hotel";
      token: string;
      homeRoute: string;
      property: AuthProperty;
      properties: AuthProperty[];
    }
  | {
      ok: true;
      kind: "portal";
      role: "agent" | "guide" | "driver";
      token: string;
      homeRoute: string;
      account: {
        id: string;
        role: string;
        loginCode: string;
        displayName: string;
        subjectId: string;
        homeRoute: string;
      };
      property: AuthProperty;
      properties: AuthProperty[];
    }
  | { ok: false; error: string };

/** Single sign-in — server resolves hotel vs agent/guide/driver. */
export async function unifiedLogin(input: {
  email: string;
  password: string;
  propertyId?: string;
}): Promise<UnifiedLoginResult> {
  try {
    const res = await fetch(`${API_BASE}/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok || data.ok === false) {
      const err = String(data.error ?? data.message ?? "Sign-in failed");
      if (
        isLocalDemoAuthEnabled() &&
        input.password.length >= 6 &&
        (err === "DATABASE_REQUIRED" || res.status >= 500)
      ) {
        return {
          ok: true,
          kind: "hotel",
          token: "local-demo-hotel",
          homeRoute: "/pin",
          property: LOCAL_DEMO_PROPERTY,
          properties: [LOCAL_DEMO_PROPERTY],
        };
      }
      return { ok: false, error: humanizeAuthError(err) };
    }

    if (data.kind === "portal") {
      const roleRaw = String(
        (data.account as { role?: string } | undefined)?.role ?? data.role ?? "agent",
      );
      const role =
        roleRaw === "guide" || roleRaw === "driver" || roleRaw === "agent"
          ? roleRaw
          : "agent";
      const account = data.account as {
        id: string;
        role: string;
        loginCode: string;
        displayName: string;
        subjectId: string;
        homeRoute?: string;
      };
      return {
        ok: true,
        kind: "portal",
        role,
        token: String(data.token),
        homeRoute: String(data.homeRoute ?? account.homeRoute ?? "/partner"),
        account: {
          id: account.id,
          role: account.role,
          loginCode: account.loginCode,
          displayName: account.displayName,
          subjectId: account.subjectId,
          homeRoute: String(data.homeRoute ?? account.homeRoute ?? "/partner"),
        },
        property: data.property as AuthProperty,
        properties: (data.properties as AuthProperty[] | undefined) ?? [
          data.property as AuthProperty,
        ],
      };
    }

    const rawList =
      (data.properties as AuthProperty[] | undefined) ??
      ([data.property].filter(Boolean) as AuthProperty[]);
    const properties = filterDeskProperties(rawList);
    const property = preferLiveProperty(properties, data.property as AuthProperty);
    return {
      ok: true,
      kind: "hotel",
      token: String(data.token),
      homeRoute: String(data.homeRoute ?? "/pin"),
      property,
      properties,
    };
  } catch (err) {
    if (isLocalDemoAuthEnabled() && input.password.length >= 6) {
      return {
        ok: true,
        kind: "hotel",
        token: "local-demo-hotel",
        homeRoute: "/pin",
        property: LOCAL_DEMO_PROPERTY,
        properties: [LOCAL_DEMO_PROPERTY],
      };
    }
    return {
      ok: false,
      error: humanizeAuthError(err instanceof Error ? err.message : "Sign-in failed"),
    };
  }
}

/** Org member email/password → owner JWT for staff PIN pad. */
export async function loginHotelEmail(input: {
  email: string;
  password: string;
  propertyId?: string;
}): Promise<
  | {
      ok: true;
      token: string;
      homeRoute: string;
      property: AuthProperty;
      properties: AuthProperty[];
    }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(`${API_BASE}/v1/auth/hotel/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok || data.ok === false) {
      const err = String(data.error ?? data.message ?? "Sign-in failed");
      if (
        isLocalDemoAuthEnabled() &&
        input.password.length >= 6 &&
        (err === "DATABASE_REQUIRED" || res.status >= 500)
      ) {
        return {
          ok: true,
          token: "local-demo-hotel",
          homeRoute: "/pin",
          property: LOCAL_DEMO_PROPERTY,
          properties: [LOCAL_DEMO_PROPERTY],
        };
      }
      return { ok: false, error: humanizeAuthError(err) };
    }
    const rawList =
      (data.properties as AuthProperty[] | undefined) ??
      ([data.property].filter(Boolean) as AuthProperty[]);
    const properties = filterDeskProperties(rawList);
    const property = preferLiveProperty(properties, data.property as AuthProperty);
    return {
      ok: true,
      token: String(data.token),
      homeRoute: String(data.homeRoute ?? "/pin"),
      property,
      properties,
    };
  } catch (err) {
    if (isLocalDemoAuthEnabled() && input.password.length >= 6) {
      return {
        ok: true,
        token: "local-demo-hotel",
        homeRoute: "/pin",
        property: LOCAL_DEMO_PROPERTY,
        properties: [LOCAL_DEMO_PROPERTY],
      };
    }
    return { ok: false, error: err instanceof Error ? err.message : "Sign-in failed" };
  }
}

/** Agent/guide/driver email+password → multi-hotel portal JWT. */
export async function portalEmailLogin(input: {
  role: "agent" | "guide" | "driver";
  email: string;
  password: string;
  propertyId?: string;
}): Promise<
  | {
      ok: true;
      token: string;
      homeRoute: string;
      account: {
        id: string;
        role: string;
        loginCode: string;
        displayName: string;
        subjectId: string;
      };
      property: AuthProperty;
      properties: AuthProperty[];
    }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(`${API_BASE}/v1/auth/portal/email-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        error: humanizeAuthError(String(data.error ?? data.message ?? "Sign-in failed")),
      };
    }
    return {
      ok: true,
      token: String(data.token),
      homeRoute: String(data.homeRoute ?? "/partner"),
      account: data.account as {
        id: string;
        role: string;
        loginCode: string;
        displayName: string;
        subjectId: string;
      },
      property: data.property as AuthProperty,
      properties: (data.properties as AuthProperty[] | undefined) ?? [
        data.property as AuthProperty,
      ],
    };
  } catch (err) {
    return {
      ok: false,
      error: humanizeAuthError(err instanceof Error ? err.message : "Sign-in failed"),
    };
  }
}

export async function portalLogin(input: {
  role: "agent" | "guide" | "driver";
  propertySlug: string;
  loginCode: string;
  pin: string;
  confirmPin?: string;
}): Promise<
  | {
      ok: true;
      token: string;
      homeRoute: string;
      pinWasReset?: boolean;
      account: {
        id: string;
        role: string;
        loginCode: string;
        displayName: string;
        subjectId: string;
      };
      property: AuthProperty;
    }
  | { ok: false; status: number; error: string; resetRequired?: boolean }
> {
  const res = await fetch(`${API_BASE}/v1/auth/portal/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (res.status === 409 && data.error === "PIN_RESET_REQUIRED") {
    return {
      ok: false,
      status: 409,
      error: String(data.message ?? "Set a new PIN"),
      resetRequired: true,
    };
  }
  if (!res.ok || data.ok === false) {
    return { ok: false, status: res.status, error: String(data.error ?? "Login failed") };
  }
  return {
    ok: true,
    token: String(data.token),
    homeRoute: String(data.homeRoute ?? "/partner"),
    pinWasReset: Boolean(data.pinWasReset),
    account: data.account as {
      id: string;
      role: string;
      loginCode: string;
      displayName: string;
      subjectId: string;
    },
    property: data.property as AuthProperty,
  };
}

export async function fetchAuthProperties(signal?: AbortSignal): Promise<AuthProperty[]> {
  const res = await fetch(`${API_BASE}/v1/auth/properties`, {
    signal,
    headers: authHeaders(),
  });
  const data = (await res.json()) as { ok?: boolean; properties?: AuthProperty[]; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || "Could not load hotels");
  return data.properties ?? [];
}

/** Re-issue owner hotel gate JWT for another property in the same org. */
export async function switchHotelProperty(input: {
  propertyId?: string;
  propertySlug?: string;
}): Promise<
  | { ok: true; token: string; property: AuthProperty }
  | { ok: false; error: string }
> {
  try {
    const token = readHotelToken();
    if (!token) return { ok: false, error: "Hotel session required" };
    const res = await fetch(`${API_BASE}/v1/auth/hotel/switch-property`, {
      method: "POST",
      headers: authHeaders({
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok || data.ok === false || !data.token || !data.property) {
      return { ok: false, error: String(data.error ?? "Could not switch hotel") };
    }
    return {
      ok: true,
      token: String(data.token),
      property: data.property as AuthProperty,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not switch hotel" };
  }
}

export type OwnerHotelSwitch = {
  hotelToken: string;
  token: string;
  homeRoute: string;
  staff: { id: string; fullName: string; deskRole: string | null; employeeCode: string | null };
  property: AuthProperty;
};

/** Owner-only: re-authenticate at another org hotel with that hotel's owner PIN. */
export async function switchHotelWithOwnerPin(input: {
  propertyId: string;
  pin: string;
}): Promise<{ ok: true; data: OwnerHotelSwitch } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${API_BASE}/v1/auth/pin/switch-hotel`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok || data.ok === false || !data.token || !data.hotelToken || !data.property) {
      return { ok: false, error: String(data.error ?? "Could not switch hotel") };
    }
    return { ok: true, data: data as unknown as OwnerHotelSwitch };
  } catch (err) {
    console.error("[pin-auth] owner hotel switch failed", err);
    return { ok: false, error: err instanceof Error ? err.message : "Could not switch hotel" };
  }
}

function localDemoStaffList(): AuthStaff[] {
  return LOCAL_DEMO_PINS.map((s) => ({
    id: s.staffId,
    fullName: s.fullName,
    employeeCode: s.employeeCode,
    deskRole: s.deskRole,
    homeRoute: s.homeRoute,
    pinSet: true,
    pinResetRequired: false,
  }));
}

export async function fetchAuthStaff(
  propertySlug: string,
  signal?: AbortSignal,
): Promise<{ property: AuthProperty; staff: AuthStaff[] }> {
  try {
    const q = new URLSearchParams({ propertySlug });
    const res = await fetch(`${API_BASE}/v1/auth/staff?${q}`, {
      signal,
      headers: authHeaders({ Authorization: `Bearer ${readHotelToken() ?? activeBearer() ?? ""}` }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      property?: AuthProperty;
      staff?: AuthStaff[];
      error?: string;
    };
    if (!res.ok || !data.ok || !data.property) {
      if (isLocalDemoAuthEnabled()) {
        return {
          property: { ...LOCAL_DEMO_PROPERTY, slug: propertySlug || LOCAL_DEMO_PROPERTY.slug },
          staff: localDemoStaffList(),
        };
      }
      throw new Error(data.error || "Could not load staff");
    }
    return { property: data.property, staff: data.staff ?? [] };
  } catch (err) {
    if (isLocalDemoAuthEnabled() && !(err instanceof DOMException && err.name === "AbortError")) {
      return {
        property: { ...LOCAL_DEMO_PROPERTY, slug: propertySlug || LOCAL_DEMO_PROPERTY.slug },
        staff: localDemoStaffList(),
      };
    }
    throw err;
  }
}

export type PinAuthResult =
  | {
      ok: true;
      token: string;
      homeRoute: string;
      pinWasReset?: boolean;
      staff: {
        id: string;
        fullName: string;
        deskRole: string | null;
        employeeCode: string | null;
      };
      property: AuthProperty;
    }
  | { ok: false; status: number; error: string; resetRequired?: boolean };

async function verifyLocalDemoPin(input: {
  propertySlug: string;
  staffId?: string;
  pin: string;
}): Promise<PinAuthResult> {
  const hit = input.staffId
    ? LOCAL_DEMO_PINS.find((s) => s.staffId === input.staffId && s.pin === input.pin)
    : LOCAL_DEMO_PINS.find((s) => s.pin === input.pin);
  if (!hit) {
    return { ok: false, status: 401, error: "Incorrect PIN" };
  }
  /* Prefer HMAC tokens from API e2e routes when available (money commands need verifyDeskToken). */
  try {
    const res = await fetch(`${API_BASE}/v1/auth/e2e/staff-pin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ staffKey: hit.staffId, pin: input.pin }),
    });
    const data = await readJson(res);
    if (res.ok && data.ok !== false && data.token) {
      return {
        ok: true,
        token: String(data.token),
        homeRoute: String(data.homeRoute ?? hit.homeRoute),
        staff: (data.staff as PinAuthResult extends { ok: true; staff: infer S } ? S : never) ?? {
          id: hit.staffId,
          fullName: hit.fullName,
          deskRole: hit.deskRole,
          employeeCode: hit.employeeCode,
        },
        property: (data.property as AuthProperty) ?? {
          ...LOCAL_DEMO_PROPERTY,
          slug: input.propertySlug || LOCAL_DEMO_PROPERTY.slug,
        },
      };
    }
  } catch {
    /* fall through — e2e route not running */
  }
  return {
    ok: false,
    status: 503,
    error: "E2E demo auth unavailable — start API with ALLOW_E2E_DEMO_AUTH=1",
  };
}

export async function verifyStaffPin(input: {
  propertySlug: string;
  /** Omit for anonymous PIN pad. */
  staffId?: string;
  pin: string;
  confirmPin?: string;
}): Promise<PinAuthResult> {
  /* Local Vite UAT / Playwright — never hit GoTrue with the synthetic hotel gate. */
  if (isLocalDemoAuthEnabled() && readHotelToken() === "local-demo-hotel") {
    return verifyLocalDemoPin(input);
  }
  try {
    const hotel = readHotelToken();
    const res = await fetch(`${API_BASE}/v1/auth/pin`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hotel ? { Authorization: `Bearer ${hotel}` } : {}),
      },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (res.status === 409 && data.error === "PIN_RESET_REQUIRED") {
      return {
        ok: false,
        status: 409,
        error: String(data.message ?? "Set a new PIN"),
        resetRequired: true,
      };
    }
    if (!res.ok || data.ok === false) {
      if (
        isLocalDemoAuthEnabled() &&
        (String(data.error) === "DATABASE_REQUIRED" || res.status >= 500)
      ) {
        return verifyLocalDemoPin(input);
      }
      return {
        ok: false,
        status: res.status,
        error: String(data.error ?? "Incorrect PIN"),
      };
    }
    return {
      ok: true,
      token: String(data.token),
      homeRoute: String(data.homeRoute ?? "/desk"),
      pinWasReset: Boolean(data.pinWasReset),
      staff: data.staff as PinAuthResult extends { ok: true; staff: infer S } ? S : never,
      property: data.property as AuthProperty,
    };
  } catch {
    if (isLocalDemoAuthEnabled()) return verifyLocalDemoPin(input);
    return { ok: false, status: 0, error: "PIN verification failed" };
  }
}

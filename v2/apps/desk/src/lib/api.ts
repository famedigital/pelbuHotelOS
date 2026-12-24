/** Desk → clean v2 API. Dev actor until PIN gateway issues JWTs. */

import { consumePosTabHandoff } from "./open-pos-till";

/**
 * Empty string = same-origin (production nginx proxies /v1 + /health).
 * Unset in local Vite → localhost API. Explicit VITE_API_URL overrides.
 */
const VITE_API_URL: string | undefined = import.meta.env?.VITE_API_URL;

export const API_BASE =
  VITE_API_URL !== undefined
    ? String(VITE_API_URL).replace(/\/$/, "")
    : "http://127.0.0.1:4200";

/** Absolute URL for fetch / EventSource when API_BASE may be same-origin "". */
export function apiAbsoluteUrl(path: string): URL {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (API_BASE) return new URL(`${API_BASE}${p}`);
  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:4280";
  return new URL(p, origin);
}

export function sessionBearer(): string | null {
  try {
    const existing =
      sessionStorage.getItem("hos.v2.desk.token") ||
      sessionStorage.getItem("hos.v2.portal.token") ||
      sessionStorage.getItem("hos.v2.hotel.token");
    if (existing) return existing;
    consumePosTabHandoff();
    return (
      sessionStorage.getItem("hos.v2.desk.token") ||
      sessionStorage.getItem("hos.v2.portal.token") ||
      sessionStorage.getItem("hos.v2.hotel.token")
    );
  } catch {
    return null;
  }
}

/** Fired when active `hos.v2.propertyId` changes (hotel switch / login). */
export const HOS_PROPERTY_CHANGED_EVENT = "hos:v2:property-changed";
const PROPERTY_CHANNEL_NAME = "hos-v2-property-changed";

let propertyChannel: BroadcastChannel | null = null;
function getPropertyChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!propertyChannel) {
    propertyChannel = new BroadcastChannel(PROPERTY_CHANNEL_NAME);
    propertyChannel.addEventListener("message", (ev) => {
      const data = ev.data as { propertyId?: string } | null;
      const incoming = data?.propertyId;
      const current = sessionStorage.getItem("hos.v2.desk.property");
      if (!incoming || !current) return;
      try {
        const parsed = JSON.parse(current) as { id?: string };
        if (parsed.id && parsed.id !== incoming) {
          /* Cross-tab tenant switch wipe (adapted from GoKora forget-shop-browser.ts). */
          sessionStorage.removeItem("hos.v2.desk.token");
          sessionStorage.removeItem("hos.v2.desk.staff");
          sessionStorage.removeItem("hos.v2.desk.property");
          window.dispatchEvent(new Event(HOS_PROPERTY_CHANGED_EVENT));
          window.location.reload();
        }
      } catch {
        /* ignore malformed stored JSON */
      }
    });
  }
  return propertyChannel;
}

if (typeof window !== "undefined") {
  getPropertyChannel();
}

export function notifyPropertyChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(HOS_PROPERTY_CHANGED_EVENT));
  try {
    const propertyId = localStorage.getItem("hos.v2.propertyId");
    if (propertyId) {
      getPropertyChannel()?.postMessage({ propertyId });
    }
  } catch {
    /* ignore */
  }
}

/** Active tenant from hotel login; falls back to local demo id only. */
export function sessionPropertyId(): string {
  try {
    return localStorage.getItem("hos.v2.propertyId") || DEV_PROPERTY_ID;
  } catch {
    return DEV_PROPERTY_ID;
  }
}

/** Stable demo property for local deep-page work (not Pelbu hardcode in product). */
export const DEV_PROPERTY_ID = "00000000-0000-4000-8000-000000000001";

export const DEV_ACTOR = {
  staffId: "00000000-0000-4000-8000-0000000000aa",
  role: "gm",
  propertyId: DEV_PROPERTY_ID,
  tenantId: DEV_PROPERTY_ID,
};

type Inflight = {
  promise: Promise<unknown>;
  controller: AbortController;
};

const inflightGets = new Map<string, Inflight>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts?: { retries?: number; timeoutMs?: number },
): Promise<Response> {
  const retries = opts?.retries ?? 2;
  const timeoutMs = opts?.timeoutMs ?? 10_000;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parent = init.signal;
    const onParentAbort = () => controller.abort();
    if (parent) {
      if (parent.aborted) controller.abort();
      else parent.addEventListener("abort", onParentAbort, { once: true });
    }
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (parent) parent.removeEventListener("abort", onParentAbort);
      /* Retry transient upstream failures. */
      if (res.status >= 500 && attempt < retries) {
        await sleep(300 * 2 ** attempt);
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (parent) parent.removeEventListener("abort", onParentAbort);
      lastErr = err;
      const aborted =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");
      if (aborted && parent?.aborted) throw err;
      if (attempt < retries) {
        await sleep(300 * 2 ** attempt);
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export const SESSION_EXPIRED_FLAG = "hos.v2.sessionExpired";
let sessionExpiryHandled = false;

/**
 * Staff PIN token expired or was revoked: every later call would 401 too, so drop the staff
 * session once and send the desk back to the PIN gateway instead of painting raw JSON errors.
 */
function noteUnauthorized(status: number, path: string): void {
  if (status !== 401 || path.startsWith("/v1/auth/") || sessionExpiryHandled) return;
  try {
    if (/^\/(rates\/s|rates\/share|r|t|trip-share)\//.test(window.location.pathname)) return;
    if (!sessionStorage.getItem("hos.v2.desk.token")) return;
    sessionExpiryHandled = true;
    console.warn("[api] staff session rejected (401) — returning to PIN gateway", { path });
    sessionStorage.removeItem("hos.v2.desk.token");
    sessionStorage.removeItem("hos.v2.desk.staff");
    sessionStorage.setItem(SESSION_EXPIRED_FLAG, "1");
    window.location.assign("/");
  } catch (err) {
    console.error("[api] session expiry redirect failed", err);
  }
}

/** Coalesced GET — identical in-flight paths share one network round-trip. */
export async function apiGet<T>(
  path: string,
  opts?: { signal?: AbortSignal; retries?: number },
): Promise<T> {
  const key = path;
  const existing = inflightGets.get(key);
  if (existing) {
    return existing.promise as Promise<T>;
  }
  const controller = new AbortController();
  if (opts?.signal) {
    if (opts.signal.aborted) controller.abort();
    else {
      opts.signal.addEventListener("abort", () => controller.abort(), {
        once: true,
      });
    }
  }
  const promise = (async () => {
    try {
      const token = sessionBearer();
      const res = await fetchWithRetry(
        `${API_BASE}${path}`,
        {
          method: "GET",
          signal: controller.signal,
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
        { retries: opts?.retries ?? 2 },
      );
      if (!res.ok) {
        noteUnauthorized(res.status, path);
        const text = await res.text();
        throw new Error(text || `GET ${path} failed (${res.status})`);
      }
      return (await res.json()) as T;
    } finally {
      inflightGets.delete(key);
    }
  })();
  inflightGets.set(key, { promise, controller });
  return promise;
}

let commandsInFlight = 0;

/** Live refresh waits while a save is in flight so polls never starve or clobber a commit. */
export function commandsInFlightCount(): number {
  return commandsInFlight;
}

export async function runCommandRaw<T>(
  command: string,
  input: Record<string, unknown>,
  opts?: { signal?: AbortSignal },
): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  commandsInFlight += 1;
  try {
    return await runCommandRawInner<T>(command, input, opts);
  } finally {
    commandsInFlight -= 1;
  }
}

async function runCommandRawInner<T>(
  command: string,
  input: Record<string, unknown>,
  opts?: { signal?: AbortSignal },
): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  try {
    const propertyId = sessionPropertyId();
    const token = sessionBearer();
    const actor = {
      ...DEV_ACTOR,
      propertyId,
      tenantId: propertyId,
    };
    const res = await fetchWithRetry(
      `${API_BASE}/v1/command`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          command,
          input: { ...input, propertyId },
          actor,
        }),
        signal: opts?.signal,
      },
      { retries: 1, timeoutMs: 15_000 },
    );
    noteUnauthorized(res.status, "/v1/command");
    const body = (await res.json()) as { ok: boolean; data?: T; error?: string; code?: string };
    if (!body.ok) {
      return {
        ok: false,
        error: body.error ?? `Command ${command} failed`,
        ...(body.code ? { code: body.code } : {}),
      };
    }
    return { ok: true, data: body.data as T };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[api] runCommand failed", { command, err: msg });
    return { ok: false, error: "API_UNREACHABLE" };
  }
}

export async function runCommand<T>(
  command: string,
  input: Record<string, unknown>,
  opts?: { bufferOffline?: boolean; signal?: AbortSignal },
): Promise<{ ok: true; data: T } | { ok: false; error: string; queued?: boolean }> {
  const res = await runCommandRaw<T>(command, input, { signal: opts?.signal });
  if (res.ok) return res;
  if (res.error === "API_UNREACHABLE" && opts?.bufferOffline !== false) {
    try {
      const { enqueueOfflineCommand } = await import("./offline-buffer");
      await enqueueOfflineCommand(command, {
        ...input,
        propertyId: sessionPropertyId(),
      });
      return { ok: false, error: "API_UNREACHABLE", queued: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[api] offline enqueue failed", { command, err: msg });
    }
  }
  return res;
}

/** Lightweight health probe for shell connection pill. */
export async function probeApiHealth(): Promise<{
  ok: boolean;
  ms: number;
  error?: string;
}> {
  const t0 = performance.now();
  try {
    const res = await fetchWithRetry(
      `${API_BASE}/health`,
      { method: "GET" },
      { retries: 0, timeoutMs: 4_000 },
    );
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) return { ok: false, ms, error: `HTTP ${res.status}` };
    return { ok: true, ms };
  } catch (err) {
    return {
      ok: false,
      ms: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Hard-law commands that must not silently invent money — local demo only when API refuses. */
export function isOpsDbUnavailable(error: string): boolean {
  return (
    error === "DATABASE_REQUIRED" ||
    error === "PROPERTY_NOT_FOUND" ||
    error === "API_UNREACHABLE"
  );
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

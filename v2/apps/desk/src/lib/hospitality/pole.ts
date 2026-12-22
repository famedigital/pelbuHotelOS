/** Customer pole display BroadcastChannel protocol — exact port of C:\GitHub\POS\lib\pos\pole.ts */
export const POLE_CHANNEL = "kora-pole";
export const POLE_LAST_KEY = "kora-pole-last";

export type PoleLine = { name: string; qty: number; rate: number };

export type PolePayload = {
  shop: string;
  logo?: string;
  lines: PoleLine[];
  total: number;
  gst: number;
  qr: string;
  payNu?: number;
  thanks?: boolean;
  change?: number;
  counterNo?: number;
  tenderAt?: number;
};

export function isPolePayload(msg: unknown): msg is PolePayload {
  if (!msg || typeof msg !== "object") return false;
  const m = msg as Record<string, unknown>;
  return (
    typeof m.shop === "string" &&
    Array.isArray(m.lines) &&
    typeof m.total === "number" &&
    typeof m.gst === "number" &&
    typeof m.qr === "string"
  );
}

export function polePost(payload: PolePayload) {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(POLE_LAST_KEY, JSON.stringify({ at: Date.now(), pole: payload }));
    } catch {
      /* ignore quota */
    }
  }
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(POLE_CHANNEL);
    ch.postMessage(payload);
    ch.close();
  } catch {
    /* ignore */
  }
}

export function poleReadLast(maxAgeMs = 3 * 60_000): PolePayload | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(POLE_LAST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; pole?: unknown };
    if (!parsed?.at || Date.now() - parsed.at > maxAgeMs) return null;
    return isPolePayload(parsed.pole) ? parsed.pole : null;
  } catch {
    return null;
  }
}

/**
 * F&B POS opens as a dedicated till tab (GoKora Restaurant style):
 * full viewport, no desk sidebar / header chrome.
 *
 * Uses a short-lived (15s) one-time localStorage handoff so opening with
 * `noopener,noreferrer` stays authenticated in the new tab without leaving
 * bearer tokens persisted in localStorage.
 */
export const POS_TILL_PATH = "/pos?bare=1";
export const POS_HANDOFF_KEY = "hos.v2.pos.handoff";
const HANDOFF_TTL_MS = 15_000;

export type PosTabHandoff = {
  deskToken?: string | null;
  deskStaff?: string | null;
  deskProperty?: string | null;
  deskHomeRoute?: string | null;
  hotelToken?: string | null;
  hotelProperty?: string | null;
  expiresAt: number;
};

function writePosTabHandoff(): void {
  try {
    const payload: PosTabHandoff = {
      deskToken: sessionStorage.getItem("hos.v2.desk.token"),
      deskStaff: sessionStorage.getItem("hos.v2.desk.staff"),
      deskProperty: sessionStorage.getItem("hos.v2.desk.property"),
      deskHomeRoute: sessionStorage.getItem("hos.v2.desk.homeRoute"),
      hotelToken: sessionStorage.getItem("hos.v2.hotel.token"),
      hotelProperty: sessionStorage.getItem("hos.v2.hotel.property"),
      expiresAt: Date.now() + HANDOFF_TTL_MS,
    };
    if (payload.deskToken || payload.hotelToken) {
      localStorage.setItem(POS_HANDOFF_KEY, JSON.stringify(payload));
    }
  } catch {
    /* ignore storage quota/privacy errors */
  }
}

/** Called once on new tab boot to hydrate sessionStorage from a fresh POS handoff. */
export function consumePosTabHandoff(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (sessionStorage.getItem("hos.v2.desk.token")) return false;
    const raw = localStorage.getItem(POS_HANDOFF_KEY);
    if (!raw) return false;
    localStorage.removeItem(POS_HANDOFF_KEY);
    const parsed = JSON.parse(raw) as Partial<PosTabHandoff>;
    if (!parsed.expiresAt || parsed.expiresAt < Date.now()) return false;
    if (parsed.deskToken) sessionStorage.setItem("hos.v2.desk.token", parsed.deskToken);
    if (parsed.deskStaff) sessionStorage.setItem("hos.v2.desk.staff", parsed.deskStaff);
    if (parsed.deskProperty) sessionStorage.setItem("hos.v2.desk.property", parsed.deskProperty);
    if (parsed.deskHomeRoute) sessionStorage.setItem("hos.v2.desk.homeRoute", parsed.deskHomeRoute);
    if (parsed.hotelToken) sessionStorage.setItem("hos.v2.hotel.token", parsed.hotelToken);
    if (parsed.hotelProperty) sessionStorage.setItem("hos.v2.hotel.property", parsed.hotelProperty);
    return Boolean(parsed.deskToken || parsed.hotelToken);
  } catch {
    return false;
  }
}

export function openPosTillTab(): void {
  if (typeof window === "undefined") return;
  writePosTabHandoff();
  const url = new URL(POS_TILL_PATH, window.location.origin);
  window.open(url.toString(), "_blank", "noopener,noreferrer");
}

/** Same-tab till (PIN home / deep link) — chrome stripped by App shell. */
export function posTillHref(): string {
  return POS_TILL_PATH;
}

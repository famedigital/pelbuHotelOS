/**
 * F&B POS opens as a dedicated till tab (GoKora Restaurant style):
 * full viewport, no desk sidebar / header chrome.
 *
 * Chrome clones sessionStorage only when the new tab keeps an opener.
 * `noopener` returns null and leaves the new tab logged out. Use a named
 * same-origin window plus a short-lived localStorage handoff so the till
 * boots on the current staff session without a second login.
 */
export const POS_TILL_PATH = "/pos?bare=1";
export const POS_TILL_WINDOW = "hos-pos-till";
export const POS_HANDOFF_KEY = "hos.v2.pos.handoff";
const HANDOFF_TTL_MS = 60_000;

export type PosTabHandoff = {
  deskToken?: string | null;
  deskStaff?: string | null;
  deskProperty?: string | null;
  deskHomeRoute?: string | null;
  hotelToken?: string | null;
  hotelProperty?: string | null;
  expiresAt: number;
};

function readHandoffRaw(): string | null {
  try {
    return localStorage.getItem(POS_HANDOFF_KEY);
  } catch (err) {
    console.error("[pos-till] handoff read failed", err);
    return null;
  }
}

/** Write the current desk session so a new POS tab can boot without login. */
export function writePosTabHandoff(): void {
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
  } catch (err) {
    console.error("[pos-till] handoff write failed", err);
  }
}

/** Called once on new tab boot to hydrate sessionStorage from a fresh POS handoff. */
export function consumePosTabHandoff(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (sessionStorage.getItem("hos.v2.desk.token")) return false;
    const raw = readHandoffRaw();
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<PosTabHandoff>;
    if (!parsed.expiresAt || parsed.expiresAt < Date.now()) {
      localStorage.removeItem(POS_HANDOFF_KEY);
      return false;
    }
    if (parsed.deskToken) sessionStorage.setItem("hos.v2.desk.token", parsed.deskToken);
    if (parsed.deskStaff) sessionStorage.setItem("hos.v2.desk.staff", parsed.deskStaff);
    if (parsed.deskProperty) sessionStorage.setItem("hos.v2.desk.property", parsed.deskProperty);
    if (parsed.deskHomeRoute) sessionStorage.setItem("hos.v2.desk.homeRoute", parsed.deskHomeRoute);
    if (parsed.hotelToken) sessionStorage.setItem("hos.v2.hotel.token", parsed.hotelToken);
    if (parsed.hotelProperty) sessionStorage.setItem("hos.v2.hotel.property", parsed.hotelProperty);
    localStorage.removeItem(POS_HANDOFF_KEY);
    return Boolean(parsed.deskToken || parsed.hotelToken);
  } catch (err) {
    console.error("[pos-till] handoff consume failed", err);
    return false;
  }
}

export function openPosTillTab(): void {
  if (typeof window === "undefined") return;
  writePosTabHandoff();
  const url = new URL(POS_TILL_PATH, window.location.origin).toString();
  const opened = window.open(url, POS_TILL_WINDOW);
  if (opened) {
    opened.focus();
    return;
  }
  window.location.assign(url);
}

/** Same-tab till (PIN home / deep link) — chrome stripped by App shell. */
export function posTillHref(): string {
  return POS_TILL_PATH;
}

/**
 * Mobile-first burst when a guest QR order / ping lands on Counter.
 * Vibrate + optional short beep (no cloud audio).
 */

export type FloorBurstKind = "qr_order" | "bill" | "waiter" | "water";

const BURST_MS = 8_000;

export function floorBurstMs(reduceMotion: boolean): number {
  return reduceMotion ? 0 : BURST_MS;
}

/** Pattern: long-short-long — readable as “new order”. */
export function vibrateFloorBurst(kind: FloorBurstKind = "qr_order"): void {
  if (typeof navigator === "undefined") return;
  const vib = navigator.vibrate?.bind(navigator);
  if (!vib) return;
  try {
    if (kind === "qr_order") vib([280, 90, 280, 90, 420]);
    else if (kind === "bill") vib([160, 60, 160, 60, 160]);
    else vib([220, 80, 220]);
  } catch (e) {
    console.warn("[pos-hosp] vibration unsupported", e);
  }
}

let lastBeepAt = 0;

/** Soft oscillator chirp — louder than speech alone on a noisy floor. */
export function beepFloorBurst(kind: FloorBurstKind = "qr_order"): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (now - lastBeepAt < 900) return;
  lastBeepAt = now;
  try {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = kind === "qr_order" ? 880 : kind === "bill" ? 660 : 740;
    g.gain.value = 0.0001;
    o.connect(g);
    g.connect(ctx.destination);
    const t0 = ctx.currentTime;
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
    o.start(t0);
    o.stop(t0 + 0.3);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 400);
  } catch (e) {
    console.warn("[pos-hosp] order chime failed", e);
  }
}

export function fireFloorOrderBurst(kind: FloorBurstKind = "qr_order"): void {
  vibrateFloorBurst(kind);
  beepFloorBurst(kind);
}

/**
 * Kiosk fullscreen + Chromium Escape keyboard lock.
 * Adapted from GoKora `lib/pos/kiosk.ts` so Esc closes in-POS sheets before exiting fullscreen.
 */
type NavKeyboard = {
  lock: (keyCodes?: Iterable<string>) => Promise<void>;
  unlock: () => void;
};

function navKeyboard(): NavKeyboard | undefined {
  if (typeof navigator === "undefined") return undefined;
  const k = (navigator as Navigator & { keyboard?: Partial<NavKeyboard> }).keyboard;
  if (typeof k?.lock !== "function" || typeof k.unlock !== "function") return undefined;
  return k as NavKeyboard;
}

export function unlockKeyboard(): void {
  try {
    navKeyboard()?.unlock();
  } catch {
    /* ignore */
  }
}

export function isDocumentKiosk(): boolean {
  return typeof document !== "undefined" && document.fullscreenElement === document.documentElement;
}

export function kioskEscAction(
  overlay: boolean,
  kiosk: boolean,
): "close-sheet" | "leave-kiosk" | "noop" {
  if (overlay) return "close-sheet";
  if (kiosk) return "leave-kiosk";
  return "noop";
}

export async function enterKiosk(): Promise<void> {
  if (!isDocumentKiosk()) {
    await document.documentElement.requestFullscreen();
  }
  try {
    await navKeyboard()?.lock(["Escape"]);
  } catch {
    /* Chromium only */
  }
}

export async function leaveKiosk(): Promise<void> {
  unlockKeyboard();
  if (typeof document !== "undefined" && document.fullscreenElement) {
    await document.exitFullscreen();
  }
}

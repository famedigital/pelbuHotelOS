/** Restaurant Command Till — capture-phase, mode-aware. Exact port from C:\GitHub\POS\lib\hospitality\hotkeys.ts */

export type HospMode = "floor" | "rail" | "check" | "review" | "tender" | "addDish";

export function isFunctionKey(e: KeyboardEvent) {
  return /^F([2-9]|1[0-2])$/.test(e.key);
}

/** Block browser from stealing F2–F12 (especially F10). */
export function preventFunctionKeys(e: KeyboardEvent) {
  if (isFunctionKey(e)) {
    e.preventDefault();
    return true;
  }
  return false;
}

export function typingInField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export type HospKeyAction =
  | { type: "floor" }
  | { type: "openRail" }
  | { type: "openSelected" }
  | { type: "move"; dx: number; dy: number }
  | { type: "jumpTable"; index: number }
  | { type: "walkIn" }
  | { type: "takeaway" }
  | { type: "delivery" }
  | { type: "focusFind" }
  | { type: "qty"; delta: number }
  | { type: "fire" }
  | { type: "deliver" }
  | { type: "tender" }
  | { type: "openTableChord" }
  | { type: "addDish" }
  | { type: "escape" }
  | { type: "approve" }
  | { type: "reject" }
  | { type: "confirmTender" }
  | { type: "openFind" };

function isArrow(key: string) {
  return key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
}

function arrowMove(key: string): HospKeyAction {
  if (key === "ArrowLeft") return { type: "move", dx: -1, dy: 0 };
  if (key === "ArrowRight") return { type: "move", dx: 1, dy: 0 };
  if (key === "ArrowUp") return { type: "move", dx: 0, dy: -1 };
  return { type: "move", dx: 0, dy: 1 };
}

export function mapHospKey(
  e: KeyboardEvent,
  mode: HospMode,
  opts: { deliveryEnabled: boolean; inField: boolean; floorCols?: number },
): HospKeyAction | null {
  if (e.metaKey) return null;
  const inField = opts.inField;

  if (e.key === "Escape") return { type: "escape" };

  if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
    e.preventDefault();
    return { type: "openFind" };
  }

  // Function keys always (even in fields)
  if (e.key === "F6") return { type: "fire" };
  if (e.key === "F7") return { type: "deliver" };
  if (e.key === "F10") return { type: "tender" };
  if (e.key === "F3") return { type: "qty", delta: 1 };
  if (e.key === "F4") return { type: "qty", delta: -1 };

  if (mode === "tender") {
    if (e.key === "Enter") return { type: "confirmTender" };
    return null;
  }

  if (mode === "addDish") {
    if (e.key === "Enter" && !e.shiftKey) return { type: "confirmTender" };
    return null;
  }

  const onOrder = mode === "check" || mode === "review";

  if (inField) {
    if (onOrder && isArrow(e.key)) {
      if (e.shiftKey) return null;
      e.preventDefault();
      return arrowMove(e.key);
    }
    if (e.key === "Enter" && onOrder) return { type: "openSelected" };
    return null;
  }

  if (onOrder) {
    if (e.key === "a" || e.key === "A") return { type: "approve" };
    if (e.key === "r" || e.key === "R") return { type: "reject" };
  }

  if (mode === "floor" || mode === "rail") {
    if (isArrow(e.key)) {
      e.preventDefault();
      return arrowMove(e.key);
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return { type: "openSelected" };
    }
    if (e.key === "w" || e.key === "W") return { type: "walkIn" };
    if (e.key === "t" || e.key === "T") return { type: "takeaway" };
    if ((e.key === "d" || e.key === "D") && opts.deliveryEnabled) return { type: "delivery" };
    if (/^[1-9]$/.test(e.key)) return { type: "jumpTable", index: Number(e.key) - 1 };
  }

  if (onOrder) {
    if (isArrow(e.key)) {
      e.preventDefault();
      return arrowMove(e.key);
    }
    if (e.key === "Enter") {
      e.preventDefault();
      return { type: "openSelected" };
    }
  }

  return null;
}

/** Floor / rail / menu grid step — cols must match live CSS grid. */
export function stepFloorIndex(index: number, len: number, cols: number, dx: number, dy: number) {
  if (len <= 0) return 0;
  const c = Math.max(1, cols);
  return Math.min(len - 1, Math.max(0, index + dx + dy * c));
}

export function menuSheetCols(): number {
  if (typeof window === "undefined") return 3;
  const w = window.innerWidth;
  if (w >= 1280) return 4;
  return w >= 640 ? 3 : 2;
}

export function isAltOption(e: KeyboardEvent, letter: string) {
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  return e.key.toLowerCase() === letter.toLowerCase();
}

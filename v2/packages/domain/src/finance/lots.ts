/**
 * Stock lot rules ported from GoKora (`sale-fefo-scope`, `journal-live`, purchase undo preflight).
 * Shelf truth = lot qty. Earliest expiry drains first (no expiry last), then oldest stocked.
 */
import { roundQty } from "./purchase.js";

export type LotForPlan = {
  id: string;
  qty: number;
  expiryDate: string | null;
  stockedAt: string;
};

export type LotTake = { lotId: string; qty: number };

export function fefoOrder<T extends LotForPlan>(lots: T[]): T[] {
  return [...lots].sort((a, b) => {
    if (a.expiryDate && b.expiryDate && a.expiryDate !== b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate);
    if (a.expiryDate && !b.expiryDate) return -1;
    if (!a.expiryDate && b.expiryDate) return 1;
    return a.stockedAt.localeCompare(b.stockedAt);
  });
}

/** Plan which lots a drain of `qty` takes. Fails closed when shelf stock is short. */
export function planFefoDrain(
  lots: LotForPlan[],
  qty: number,
): { ok: true; takes: LotTake[] } | { ok: false; error: string; available: number } {
  const need = roundQty(qty);
  const available = roundQty(lots.reduce((s, l) => s + Math.max(0, l.qty), 0));
  if (!(need > 0)) return { ok: false, error: "Quantity must be more than 0", available };
  if (available < need) {
    return { ok: false, error: `Not enough stock: need ${need}, on shelf ${available}`, available };
  }
  const takes: LotTake[] = [];
  let left = need;
  for (const lot of fefoOrder(lots)) {
    if (left <= 0) break;
    const take = roundQty(Math.min(left, Math.max(0, lot.qty)));
    if (take > 0) {
      takes.push({ lotId: lot.id, qty: take });
      left = roundQty(left - take);
    }
  }
  return { ok: true, takes };
}

/** Set-qty: the journal delta that brings on-hand to the counted target. */
export function setQtyDelta(onHand: number, target: number): number {
  return roundQty(target - onHand);
}

export const STOCK_JOURNAL_REASONS = [
  "cycle_count",
  "damaged",
  "supplier_return",
  "internal_use",
  "bar_audit",
] as const;
export type StockJournalReason = (typeof STOCK_JOURNAL_REASONS)[number];

export const STOCK_JOURNAL_REASON_LABEL: Record<StockJournalReason, string> = {
  cycle_count: "Cycle count",
  damaged: "Damaged",
  supplier_return: "Supplier return",
  internal_use: "Internal use",
  bar_audit: "Bar audit variance",
};

/**
 * Purchase undo preflight: every received line must still be fully on its lot, otherwise the
 * undo would push shelf negative. Staff journal the gap instead of wiping sales.
 */
export function undoPreflight(
  lines: { lineId: string; name: string; receivedQty: number; lotQty: number | null }[],
): { ok: true } | { ok: false; error: string; short: { lineId: string; name: string; short: number }[] } {
  const short = lines
    .filter((l) => l.receivedQty > 0)
    .map((l) => ({ lineId: l.lineId, name: l.name, short: roundQty(l.receivedQty - Math.max(0, l.lotQty ?? 0)) }))
    .filter((s) => s.short > 0);
  if (short.length === 0) return { ok: true };
  const first = short[0]!;
  return {
    ok: false,
    error: `Cannot undo — shelf is short for ${first.name} by ${first.short}. Journal the count first; do not wipe sales.`,
    short,
  };
}

/** Days until expiry (negative = expired); null when the lot has no expiry. */
export function lotDaysLeft(expiryDate: string | null, today: string): number | null {
  if (!expiryDate) return null;
  const ms = Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export type LotHealth = "expired" | "hazard" | "expiring" | "healthy" | "no_expiry";

export function lotHealth(daysLeft: number | null): LotHealth {
  if (daysLeft === null) return "no_expiry";
  if (daysLeft < 0) return "expired";
  if (daysLeft < 14) return "hazard";
  if (daysLeft < 30) return "expiring";
  return "healthy";
}

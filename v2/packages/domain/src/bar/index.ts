/** Pure bar packing math — spirits (ml / pek / bottle), beer cases. */

export const DEFAULT_PEK_ML = 30;

export type BarReceiveUnit = "carton" | "bottle" | "pek" | "ml" | "ea";
export type BarSellSize = "pek" | "bottle" | "single" | "case";

export function peksPerBottle(
  bottleMl: number,
  pourMl: number = DEFAULT_PEK_ML,
): number {
  if (!Number.isFinite(bottleMl) || bottleMl <= 0) return 0;
  if (!Number.isFinite(pourMl) || pourMl <= 0) return 0;
  return Math.floor(bottleMl / pourMl);
}

export function mlFromBottles(bottles: number, bottleMl: number): number {
  if (!Number.isFinite(bottles) || bottles <= 0) return 0;
  if (!Number.isFinite(bottleMl) || bottleMl <= 0) return 0;
  return Math.round(bottles * bottleMl * 1000) / 1000;
}

export function bottlesFromCases(
  cases: number,
  bottlesPerCase: number,
): number {
  if (!Number.isFinite(cases) || cases <= 0) return 0;
  if (!Number.isInteger(bottlesPerCase) || bottlesPerCase < 1) return 0;
  return Math.round(cases * bottlesPerCase);
}

/** Convert waste / sale amount into ledger delta (positive = remove from on-hand). */
export function wasteQtyInBaseUnit(opts: {
  unit: BarReceiveUnit;
  amount: number;
  pourMl?: number;
  bottleSizeMl?: number | null;
}): number {
  const amount = Number(opts.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (opts.unit === "ml" || opts.unit === "ea") {
    return Math.round(amount * 1000) / 1000;
  }
  if (opts.unit === "pek") {
    const pour = opts.pourMl ?? DEFAULT_PEK_ML;
    return Math.round(amount * pour * 1000) / 1000;
  }
  if (opts.unit === "carton") {
    return 0;
  }
  const size = opts.bottleSizeMl;
  if (size != null && size > 0) {
    return mlFromBottles(amount, size);
  }
  return Math.round(amount * 1000) / 1000;
}

/**
 * Receive purchase qty into spirit ml ledger (or beer ea when bottleSizeMl null).
 * Carton → bottles × bottleMl; bottle → bottleMl each.
 */
export function receiveQtyInBaseUnit(opts: {
  unit: "carton" | "bottle" | "ea" | "ml";
  amount: number;
  bottleSizeMl?: number | null;
  bottlesPerCase?: number | null;
}): { ok: true; baseQty: number } | { ok: false; error: string } {
  const amount = Number(opts.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "Receive amount must be positive" };
  }
  if (opts.unit === "ml") {
    return { ok: true, baseQty: Math.round(amount * 1000) / 1000 };
  }
  if (opts.unit === "ea") {
    return { ok: true, baseQty: Math.round(amount * 1000) / 1000 };
  }
  const bottleMl = opts.bottleSizeMl;
  if (opts.unit === "bottle") {
    if (bottleMl != null && bottleMl > 0) {
      return { ok: true, baseQty: mlFromBottles(amount, bottleMl) };
    }
    return { ok: true, baseQty: Math.round(amount * 1000) / 1000 };
  }
  // carton / case
  const perCase = opts.bottlesPerCase;
  if (!Number.isInteger(perCase) || (perCase ?? 0) < 1) {
    return { ok: false, error: "Carton receive needs bottlesPerCase ≥ 1" };
  }
  const bottles = bottlesFromCases(amount, perCase!);
  if (bottleMl != null && bottleMl > 0) {
    return { ok: true, baseQty: mlFromBottles(bottles, bottleMl) };
  }
  return { ok: true, baseQty: bottles };
}

/** ml (or ea) drained when selling one menu unit. */
export function sellQtyInBaseUnit(opts: {
  sellSize: BarSellSize;
  qty: number;
  pourMl?: number;
  bottleSizeMl?: number | null;
}): { ok: true; baseQty: number } | { ok: false; error: string } {
  const qty = Number(opts.qty);
  if (!Number.isInteger(qty) || qty < 1) {
    return { ok: false, error: "Sell qty must be a positive integer" };
  }
  if (opts.sellSize === "pek") {
    const pour = opts.pourMl ?? DEFAULT_PEK_ML;
    return { ok: true, baseQty: Math.round(qty * pour * 1000) / 1000 };
  }
  if (opts.sellSize === "bottle" || opts.sellSize === "case") {
    const size = opts.bottleSizeMl;
    if (size != null && size > 0) {
      return { ok: true, baseQty: mlFromBottles(qty, size) };
    }
    return { ok: true, baseQty: qty };
  }
  return { ok: true, baseQty: qty };
}

export function formatPeksPerBottleLabel(
  bottleMl: number,
  pourMl: number = DEFAULT_PEK_ML,
): string {
  const peks = peksPerBottle(bottleMl, pourMl);
  return `1 bottle (${bottleMl} ml) = ${peks} pek${peks === 1 ? "" : "s"}`;
}

export function barSkuFragment(name: string): string {
  const s = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return s || "ITEM";
}

export function servingsLeft(qtyOnHand: number, qtyPerSale: number): number {
  if (!Number.isFinite(qtyOnHand) || qtyOnHand <= 0) return 0;
  if (!Number.isFinite(qtyPerSale) || qtyPerSale <= 0) return 0;
  return Math.floor(qtyOnHand / qtyPerSale);
}

/** Stock label for POS tiles — e.g. "17 peks · 1 btl". */
export function formatMenuStockLabel(opts: {
  qtyOnHand: number;
  sellSize: BarSellSize;
  pourMl?: number;
  bottleSizeMl?: number | null;
}): string {
  const pour = opts.pourMl ?? DEFAULT_PEK_ML;
  const bottleMl = opts.bottleSizeMl;
  if (opts.sellSize === "pek" && pour > 0) {
    const peks = servingsLeft(opts.qtyOnHand, pour);
    if (bottleMl != null && bottleMl > 0) {
      const full = Math.floor(opts.qtyOnHand / bottleMl);
      const remMl = Math.round((opts.qtyOnHand % bottleMl) * 1000) / 1000;
      const remPeks = servingsLeft(remMl, pour);
      return `${peks} peks · ${full} btl${remPeks > 0 ? ` +${remPeks}p` : ""}`;
    }
    return `${peks} peks`;
  }
  if (
    (opts.sellSize === "bottle" || opts.sellSize === "case") &&
    bottleMl != null &&
    bottleMl > 0
  ) {
    return `${servingsLeft(opts.qtyOnHand, bottleMl)} btl`;
  }
  return `${Math.floor(opts.qtyOnHand)} left`;
}

/**
 * Apply sell against on-hand; fail closed if insufficient stock.
 */
export function applyBarSale(opts: {
  onHand: number;
  sellSize: BarSellSize;
  qty: number;
  pourMl?: number;
  bottleSizeMl?: number | null;
}):
  | { ok: true; nextOnHand: number; drained: number }
  | { ok: false; error: string } {
  const drained = sellQtyInBaseUnit({
    sellSize: opts.sellSize,
    qty: opts.qty,
    pourMl: opts.pourMl,
    bottleSizeMl: opts.bottleSizeMl,
  });
  if (!drained.ok) return drained;
  if (opts.onHand + 1e-9 < drained.baseQty) {
    return {
      ok: false,
      error: `Insufficient bar stock — need ${drained.baseQty}, have ${opts.onHand}`,
    };
  }
  return {
    ok: true,
    nextOnHand: Math.round((opts.onHand - drained.baseQty) * 1000) / 1000,
    drained: drained.baseQty,
  };
}

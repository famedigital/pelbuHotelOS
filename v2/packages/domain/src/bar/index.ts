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
  bottlesPerCase?: number | null;
}): { ok: true; baseQty: number } | { ok: false; error: string } {
  const qty = Number(opts.qty);
  if (!Number.isInteger(qty) || qty < 1) {
    return { ok: false, error: "Sell qty must be a positive integer" };
  }
  if (opts.sellSize === "pek") {
    const pour = opts.pourMl ?? DEFAULT_PEK_ML;
    return { ok: true, baseQty: Math.round(qty * pour * 1000) / 1000 };
  }
  if (opts.sellSize === "case") {
    const perCase = opts.bottlesPerCase;
    if (!Number.isInteger(perCase) || (perCase ?? 0) < 1) {
      return { ok: false, error: "Case sale needs bottlesPerCase ≥ 1 on the stock item" };
    }
    const bottles = bottlesFromCases(qty, perCase!);
    const size = opts.bottleSizeMl;
    if (size != null && size > 0) {
      return { ok: true, baseQty: mlFromBottles(bottles, size) };
    }
    return { ok: true, baseQty: bottles };
  }
  if (opts.sellSize === "bottle") {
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

/* ── Bar stock control: issues, blind counts, variance ──────────────────── */

export const BAR_ISSUE_REASONS = [
  "staff_drink",
  "spillage",
  "breakage",
  "comp_guest",
  "kitchen_use",
  "transfer_out",
  "expired",
] as const;
export type BarIssueReason = (typeof BAR_ISSUE_REASONS)[number];

export const BAR_GROUPS = ["whisky", "rum", "vodka", "gin", "beer", "wine", "local_ara", "other"] as const;
export type BarGroup = (typeof BAR_GROUPS)[number];

/** Reasons that give drink away (not lost by accident) need a manager PIN. */
export function barIssueNeedsManagerPin(reason: BarIssueReason): boolean {
  return reason === "staff_drink" || reason === "comp_guest";
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Physical count → base qty. Spirits (bottleMl > 0) count in ml, with each open bottle
 * eyeballed in tenths (0–9). Beer / ea SKUs count whole units only.
 */
export function countedMl(opts: {
  sealedCartons: number;
  fullBottles: number;
  openTenths: readonly number[];
  caseSize?: number | null;
  bottleMl?: number | null;
}): { ok: true; baseQty: number } | { ok: false; error: string } {
  const cartons = Number(opts.sealedCartons);
  const bottles = Number(opts.fullBottles);
  if (!Number.isInteger(cartons) || cartons < 0) return { ok: false, error: "Cartons must be a whole number ≥ 0" };
  if (!Number.isInteger(bottles) || bottles < 0) return { ok: false, error: "Bottles must be a whole number ≥ 0" };
  if (opts.openTenths.length > 12) return { ok: false, error: "At most 12 open bottles per item" };
  for (const t of opts.openTenths) {
    if (!Number.isInteger(t) || t < 0 || t > 9) return { ok: false, error: "Open bottle level must be 0–9 tenths" };
  }
  const perCase = opts.caseSize != null && opts.caseSize > 0 ? Math.round(opts.caseSize) : 0;
  if (cartons > 0 && perCase < 1) return { ok: false, error: "Set bottles per carton on this item before counting cartons" };
  const wholeBottles = cartons * perCase + bottles;
  const bottleMl = opts.bottleMl != null && opts.bottleMl > 0 ? opts.bottleMl : null;
  if (bottleMl == null) {
    if (opts.openTenths.some((t) => t > 0)) {
      return { ok: false, error: "Open-bottle tenths need a bottle size (ml) on this item" };
    }
    return { ok: true, baseQty: wholeBottles };
  }
  const openMl = opts.openTenths.reduce((s, t) => s + (t / 10) * bottleMl, 0);
  return { ok: true, baseQty: r3(wholeBottles * bottleMl + openMl) };
}

export type BarLedgerMove = { kind: string; qtyDelta: number };

/**
 * Expected = Opening + Received − Sold − Issued ± other journals.
 * `onHandNow` is the locked ledger balance; opening is derived from the window moves.
 */
export function expectedMlForWindow(opts: { onHandNow: number; moves: readonly BarLedgerMove[] }): {
  opening: number;
  received: number;
  sold: number;
  issued: number;
  adjusted: number;
  expected: number;
} {
  let received = 0;
  let sold = 0;
  let issued = 0;
  let adjusted = 0;
  for (const m of opts.moves) {
    const d = Number(m.qtyDelta) || 0;
    if (m.kind === "receive" || m.kind === "opening") received += d;
    else if (m.kind === "sale") sold -= d;
    else if (m.kind === "issue") issued -= d;
    else adjusted += d;
  }
  const net = received - sold - issued + adjusted;
  return {
    opening: r3(opts.onHandNow - net),
    received: r3(received),
    sold: r3(sold),
    issued: r3(issued),
    adjusted: r3(adjusted),
    expected: r3(opts.onHandNow),
  };
}

/** Variance = Counted − Expected (negative = missing), in base qty, pegs and Nu. */
export function varianceFor(opts: {
  countedMl: number;
  expectedMl: number;
  pourMl?: number | null;
  pegPriceNu?: number | null;
  costPerBase?: number | null;
  bottleMl?: number | null;
  bottlePriceNu?: number | null;
}): { varianceMl: number; variancePegs: number | null; varianceNu: number; varianceCostNu: number } {
  const varianceMl = r3(opts.countedMl - opts.expectedMl);
  const pour = opts.pourMl != null && opts.pourMl > 0 ? opts.pourMl : null;
  const isMl = opts.bottleMl != null && opts.bottleMl > 0;
  const variancePegs = isMl && pour ? Math.round((varianceMl / pour) * 10) / 10 : null;
  const cost = opts.costPerBase != null && opts.costPerBase > 0 ? opts.costPerBase : 0;
  const varianceCostNu = r2(varianceMl * cost);
  let varianceNu = varianceCostNu;
  if (variancePegs != null && opts.pegPriceNu != null && opts.pegPriceNu > 0) {
    varianceNu = r2((varianceMl / pour!) * opts.pegPriceNu);
  } else if (!isMl && opts.bottlePriceNu != null && opts.bottlePriceNu > 0) {
    varianceNu = r2(varianceMl * opts.bottlePriceNu);
  }
  return { varianceMl, variancePegs, varianceNu, varianceCostNu };
}

/** Loss alert: a shortage worse than either threshold. Overages never alert. */
export function barVarianceAlert(opts: {
  varianceMl: number;
  variancePegs: number | null;
  varianceNu: number;
  thresholdPegs?: number;
  thresholdNu?: number;
}): boolean {
  if (opts.varianceMl >= 0) return false;
  const pegs = opts.thresholdPegs ?? 2;
  const nu = opts.thresholdNu ?? 500;
  if (opts.variancePegs != null && -opts.variancePegs >= pegs) return true;
  return -opts.varianceNu >= nu;
}

/** Shelf view of a base-qty on-hand: cartons, loose bottles, the open bottle in pegs. */
export function stockDisplay(opts: {
  onHand: number;
  bottleMl?: number | null;
  caseSize?: number | null;
  pourMl?: number | null;
}): {
  cartons: number;
  bottles: number;
  openMl: number;
  openPegs: number;
  totalPegs: number | null;
  fullBottles: number;
  negative: boolean;
} {
  const negative = opts.onHand < -1e-9;
  const onHand = Math.max(0, opts.onHand);
  const perCase = opts.caseSize != null && opts.caseSize > 0 ? Math.round(opts.caseSize) : 0;
  const bottleMl = opts.bottleMl != null && opts.bottleMl > 0 ? opts.bottleMl : null;
  const pour = opts.pourMl != null && opts.pourMl > 0 ? opts.pourMl : DEFAULT_PEK_ML;
  const fullBottles = bottleMl ? Math.floor((onHand + 1e-9) / bottleMl) : Math.floor(onHand + 1e-9);
  const openMl = bottleMl ? r3(Math.max(0, onHand - fullBottles * bottleMl)) : 0;
  const cartons = perCase > 0 ? Math.floor(fullBottles / perCase) : 0;
  return {
    cartons,
    bottles: fullBottles - cartons * perCase,
    openMl,
    openPegs: bottleMl ? Math.floor((openMl + 1e-9) / pour) : 0,
    totalPegs: bottleMl ? Math.floor((onHand + 1e-9) / pour) : null,
    fullBottles,
    negative,
  };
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

/* ── Catalog: POS bar menu → inventory bottles ─────────────────────────── */

export type BarMenuLine = {
  name: string;
  category: string;
  station: string | null;
  sellSize: string | null;
  inventorySkuCode: string | null;
  netPrice: number;
};

export type BarCatalogDraft = {
  code: string;
  name: string;
  baseUom: "ml" | "ea";
  packSizeMl: number | null;
  pourMl: number | null;
  caseSize: number;
  barGroup: BarGroup;
  pegPriceNu: number | null;
  sellPriceNu: number | null;
};

const CAFE_RE = /\b(coffee|tea|chai|cappuccino|latte|americano|espresso|mocha)\b/i;

/** Bottle / can size from a menu label. Pek suffixes like `· 30 ml` are ignored. */
export function parseBottleMlFromLabel(label: string): number | null {
  const s = label.trim();
  if (!s) return null;
  const litre = s.match(/(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|liter)\b/i);
  if (litre) {
    const n = Number(litre[1]);
    if (Number.isFinite(n) && n > 0 && n <= 20) return Math.round(n * 1000);
  }
  const ml = s.match(/(\d+(?:\.\d+)?)\s*ml\b/i);
  if (!ml) return null;
  const n = Number(ml[1]);
  if (!Number.isFinite(n) || n < 50 || n > 5000) return null;
  return Math.round(n);
}

/** Pour size from a peg / glass menu name (`K5 … · 30 ml`). */
export function pourMlFromServeName(name: string): number | null {
  const m = name.match(/[·•]\s*(\d+(?:\.\d+)?)\s*ml\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0 || n > 500) return null;
  return Math.round(n);
}

export function isCafeBarItem(category: string, name: string): boolean {
  return /cafe|coffee|tea/i.test(category) || CAFE_RE.test(name);
}

function groupFromText(raw: string): BarGroup | null {
  const t = raw.toLowerCase();
  if (/\b(whisky|whiskey|scotch)\b/.test(t)) return "whisky";
  if (/\bvodka\b/.test(t)) return "vodka";
  if (/\bgin\b/.test(t)) return "gin";
  if (/\brum\b/.test(t)) return "rum";
  if (/\b(beer|lager|weiss)\b/.test(t)) return "beer";
  if (/\bwine\b/.test(t)) return "wine";
  if (/\b(ara|chang)\b/.test(t)) return "local_ara";
  return null;
}

export function barGroupFromMenu(category: string, name: string): BarGroup {
  return groupFromText(name) ?? groupFromText(category) ?? "other";
}

function bottleDisplayName(name: string): string {
  return name.replace(/\s*[·•]\s*\d+(?:\.\d+)?\s*ml\s*$/i, "").trim();
}

/**
 * Group bar menu rows by inventory SKU code into bottle drafts.
 * Cafe / tea stay off the bottle shelf. Qty is never invented here.
 */
export function catalogDraftsFromBarMenu(lines: readonly BarMenuLine[]): BarCatalogDraft[] {
  const groups = new Map<string, BarMenuLine[]>();
  for (const line of lines) {
    if ((line.station ?? "").trim().toLowerCase() !== "bar") continue;
    if (isCafeBarItem(line.category, line.name)) continue;
    const code = (line.inventorySkuCode ?? "").trim().toUpperCase();
    if (!code) continue;
    const sell = (line.sellSize ?? "").trim().toLowerCase();
    if (sell && sell !== "bottle" && sell !== "pek" && sell !== "case" && sell !== "single") continue;
    const arr = groups.get(code) ?? [];
    arr.push(line);
    groups.set(code, arr);
  }
  const out: BarCatalogDraft[] = [];
  for (const [code, items] of groups) {
    const bottleLine =
      items.find((i) => (i.sellSize ?? "").trim().toLowerCase() === "bottle") ??
      items.find((i) => (i.sellSize ?? "").trim().toLowerCase() !== "pek") ??
      items[0]!;
    const pekLine = items.find((i) => (i.sellSize ?? "").trim().toLowerCase() === "pek");
    const group = barGroupFromMenu(bottleLine.category, bottleLine.name);
    const packSizeMl =
      parseBottleMlFromLabel(bottleLine.name) ?? parseBottleMlFromLabel(pekLine?.name ?? "");
    const pourMl = pekLine ? (pourMlFromServeName(pekLine.name) ?? DEFAULT_PEK_ML) : null;
    const spiritLike =
      Boolean(pekLine) ||
      group === "whisky" ||
      group === "vodka" ||
      group === "gin" ||
      group === "rum" ||
      group === "wine" ||
      group === "local_ara";
    const baseUom: "ml" | "ea" = spiritLike && packSizeMl ? "ml" : "ea";
    const sellPrice =
      (bottleLine.sellSize ?? "").trim().toLowerCase() === "pek"
        ? null
        : bottleLine.netPrice > 0
          ? bottleLine.netPrice
          : null;
    out.push({
      code,
      name: bottleDisplayName(bottleLine.name) || bottleLine.name.trim(),
      baseUom,
      packSizeMl,
      pourMl: baseUom === "ml" ? (pourMl ?? DEFAULT_PEK_ML) : null,
      caseSize: group === "beer" ? 24 : 12,
      barGroup: group,
      pegPriceNu: pekLine && pekLine.netPrice > 0 ? pekLine.netPrice : null,
      sellPriceNu: sellPrice,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

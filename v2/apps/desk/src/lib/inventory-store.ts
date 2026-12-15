import { create } from "zustand";
import {
  applyBarSale,
  DEFAULT_PEK_ML,
  formatMenuStockLabel,
  peksPerBottle,
  receiveQtyInBaseUnit,
  type BarSellSize,
} from "@hos-v2/domain";

export type BarKind = "spirit" | "beer" | "mixer" | "other";

export type StockSku = {
  id: string;
  code: string;
  name: string;
  uom: string;
  onHand: number;
  /** Baseline qty when the SKU was opened (period start / create). */
  openingQty: number;
  reorderAt: number;
  category: "kitchen" | "bar" | "housekeeping" | "other";
  /** Spirit ledger is ml; beer often ea. */
  barKind?: BarKind;
  bottleSizeMl?: number | null;
  bottlesPerCase?: number | null;
  standardPourMl?: number | null;
};

export type SkuLedgerRollup = {
  skuId: string;
  opening: number;
  received: number;
  reduced: number;
  onHand: number;
};

export type StockMovement = {
  id: string;
  skuId: string;
  delta: number;
  reason: "purchase" | "adjust" | "waste" | "count" | "pos_sale";
  note: string;
  at: string;
  ref?: string;
};

export type PurchaseLineInput = {
  skuId: string;
  name: string;
  qty: number;
  uom: string;
  unitCost: number;
  /** When set, converts carton/bottle → base ledger qty. */
  receiveUnit?: "carton" | "bottle" | "ea" | "ml";
};

type InventoryState = {
  skus: StockSku[];
  movements: StockMovement[];
  receiveStock: (
    lines: PurchaseLineInput[],
    ref?: string,
  ) => { ok: true; applied: number } | { ok: false; error: string };
  adjustStock: (input: {
    skuId: string;
    delta: number;
    reason: "adjust" | "waste" | "count";
    note: string;
  }) => { ok: true } | { ok: false; error: string };
  createSpiritPack: (input: {
    name: string;
    bottleSizeMl: number;
    pourMl?: number;
    bottlesPerCase?: number;
  }) => { ok: true; sku: StockSku } | { ok: false; error: string };
  createBeerPack: (input: {
    name: string;
    bottlesPerCase: number;
    bottleSizeMl?: number;
  }) => { ok: true; sku: StockSku } | { ok: false; error: string };
  receiveBar: (input: {
    skuId: string;
    unit: "carton" | "bottle" | "ea" | "ml";
    amount: number;
    ref?: string;
  }) => { ok: true; added: number } | { ok: false; error: string };
  sellBar: (input: {
    skuId: string;
    sellSize: BarSellSize;
    qty: number;
    ref?: string;
  }) => { ok: true; drained: number } | { ok: false; error: string };
};

const SEED: StockSku[] = [
  {
    id: "sku-flour",
    code: "KIT-FLOUR",
    name: "All-purpose flour",
    uom: "kg",
    onHand: 42,
    openingQty: 42,
    reorderAt: 20,
    category: "kitchen",
  },
  {
    id: "sku-rice",
    code: "KIT-RICE",
    name: "Red rice (Bhutan)",
    uom: "kg",
    onHand: 28,
    openingQty: 28,
    reorderAt: 15,
    category: "kitchen",
  },
  {
    id: "sku-oil",
    code: "KIT-OIL",
    name: "Cooking oil",
    uom: "L",
    onHand: 18,
    openingQty: 18,
    reorderAt: 10,
    category: "kitchen",
  },
  {
    id: "sku-beer",
    code: "BAR-DRUK",
    name: "Druk Lager 330ml",
    uom: "ea",
    onHand: 288,
    openingQty: 288,
    reorderAt: 48,
    category: "bar",
    barKind: "beer",
    bottleSizeMl: 330,
    bottlesPerCase: 24,
  },
  {
    id: "sku-wine",
    code: "BAR-WINE",
    name: "House red wine",
    uom: "ml",
    onHand: 18000,
    openingQty: 18000,
    reorderAt: 3000,
    category: "bar",
    barKind: "spirit",
    bottleSizeMl: 750,
    bottlesPerCase: 12,
    standardPourMl: 150,
  },
  {
    id: "sku-spirit",
    code: "BAR-OLD-MONK",
    name: "Old Monk",
    uom: "ml",
    onHand: 600,
    openingQty: 600,
    reorderAt: 300,
    category: "bar",
    barKind: "spirit",
    bottleSizeMl: 300,
    bottlesPerCase: 12,
    standardPourMl: DEFAULT_PEK_ML,
  },
  {
    id: "sku-red-label",
    code: "BAR-RED-LABEL",
    name: "Johnnie Walker Red Label",
    uom: "ml",
    /** 1 case × 12 btl × 750 ml = 9000 ml → 300 peks @ 30 ml */
    onHand: 9000,
    openingQty: 9000,
    reorderAt: 750,
    category: "bar",
    barKind: "spirit",
    bottleSizeMl: 750,
    bottlesPerCase: 12,
    standardPourMl: DEFAULT_PEK_ML,
  },
  {
    id: "sku-towel",
    code: "HK-TOWEL",
    name: "Bath towels",
    uom: "pc",
    onHand: 86,
    openingQty: 86,
    reorderAt: 40,
    category: "housekeeping",
  },
  {
    id: "sku-soap",
    code: "HK-SOAP",
    name: "Guest soap bars",
    uom: "box",
    onHand: 14,
    openingQty: 14,
    reorderAt: 5,
    category: "housekeeping",
  },
];

function skuCode(prefix: string, name: string): string {
  const frag = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16);
  return `${prefix}-${frag || "ITEM"}`;
}

/** Empty until GRN / waste / POS — openingQty on each SKU is the period baseline. */
const SEED_MOVEMENTS: StockMovement[] = [];

export const useInventoryStore = create<InventoryState>((set, get) => ({
  skus: SEED,
  movements: SEED_MOVEMENTS,

  receiveStock: (lines, ref) => {
    if (!lines.length) return { ok: false, error: "No stock lines to receive" };
    let applied = 0;
    let error: string | null = null;
    const moves: StockMovement[] = [];
    set((s) => {
      const skus = s.skus.map((sku) => ({ ...sku }));
      for (const line of lines) {
        if (line.qty <= 0) continue;
        const idx = skus.findIndex((x) => x.id === line.skuId);
        if (idx === -1) continue;
        const sku = skus[idx]!;
        let addQty = line.qty;
        if (line.receiveUnit && sku.barKind) {
          const landed = receiveQtyInBaseUnit({
            unit: line.receiveUnit,
            amount: line.qty,
            bottleSizeMl: sku.bottleSizeMl,
            bottlesPerCase: sku.bottlesPerCase,
          });
          if (!landed.ok) {
            error = landed.error;
            continue;
          }
          addQty = landed.baseQty;
        }
        skus[idx] = {
          ...sku,
          onHand: Math.round((sku.onHand + addQty) * 1000) / 1000,
        };
        moves.push({
          id: crypto.randomUUID(),
          skuId: line.skuId,
          delta: addQty,
          reason: "purchase",
          note: `${line.name}${line.receiveUnit ? ` · ${line.receiveUnit}` : ""}`,
          at: new Date().toISOString(),
          ref,
        });
        applied += 1;
      }
      return {
        skus,
        movements: [...moves, ...s.movements].slice(0, 200),
      };
    });
    if (error) return { ok: false, error };
    if (applied === 0) return { ok: false, error: "No matching SKUs for lines" };
    return { ok: true, applied };
  },

  adjustStock: ({ skuId, delta, reason, note }) => {
    const sku = get().skus.find((s) => s.id === skuId);
    if (!sku) return { ok: false, error: "SKU not found" };
    if (!note.trim()) return { ok: false, error: "Reason note required" };
    const next = Math.round((sku.onHand + delta) * 1000) / 1000;
    if (next < 0) return { ok: false, error: "On-hand cannot go negative" };
    set((s) => ({
      skus: s.skus.map((x) => (x.id === skuId ? { ...x, onHand: next } : x)),
      movements: [
        {
          id: crypto.randomUUID(),
          skuId,
          delta,
          reason,
          note: note.trim(),
          at: new Date().toISOString(),
        },
        ...s.movements,
      ].slice(0, 200),
    }));
    return { ok: true };
  },

  createSpiritPack: ({ name, bottleSizeMl, pourMl, bottlesPerCase }) => {
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, error: "Brand name required" };
    if (!(bottleSizeMl > 0)) return { ok: false, error: "Bottle size (ml) required" };
    const pour = pourMl ?? DEFAULT_PEK_ML;
    if (!(pour > 0)) return { ok: false, error: "Pek size (ml) required" };
    const sku: StockSku = {
      id: crypto.randomUUID(),
      code: skuCode("BAR", trimmed),
      name: trimmed,
      uom: "ml",
      onHand: 0,
      openingQty: 0,
      reorderAt: bottleSizeMl,
      category: "bar",
      barKind: "spirit",
      bottleSizeMl,
      bottlesPerCase: bottlesPerCase && bottlesPerCase >= 1 ? bottlesPerCase : 12,
      standardPourMl: pour,
    };
    set((s) => ({ skus: [sku, ...s.skus] }));
    return { ok: true, sku };
  },

  createBeerPack: ({ name, bottlesPerCase, bottleSizeMl }) => {
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, error: "Brand name required" };
    if (!Number.isInteger(bottlesPerCase) || bottlesPerCase < 1) {
      return { ok: false, error: "Bottles per case required" };
    }
    const sku: StockSku = {
      id: crypto.randomUUID(),
      code: skuCode("BEER", trimmed),
      name: trimmed,
      uom: "ea",
      onHand: 0,
      openingQty: 0,
      reorderAt: bottlesPerCase,
      category: "bar",
      barKind: "beer",
      bottleSizeMl: bottleSizeMl ?? null,
      bottlesPerCase,
      standardPourMl: null,
    };
    set((s) => ({ skus: [sku, ...s.skus] }));
    return { ok: true, sku };
  },

  receiveBar: ({ skuId, unit, amount, ref }) => {
    const sku = get().skus.find((s) => s.id === skuId);
    if (!sku) return { ok: false, error: "SKU not found" };
    if (!sku.barKind) return { ok: false, error: "Not a bar SKU" };
    const landed = receiveQtyInBaseUnit({
      unit,
      amount,
      bottleSizeMl: sku.bottleSizeMl,
      bottlesPerCase: sku.bottlesPerCase,
    });
    if (!landed.ok) return landed;
    set((s) => ({
      skus: s.skus.map((x) =>
        x.id === skuId
          ? {
              ...x,
              onHand: Math.round((x.onHand + landed.baseQty) * 1000) / 1000,
            }
          : x,
      ),
      movements: [
        {
          id: crypto.randomUUID(),
          skuId,
          delta: landed.baseQty,
          reason: "purchase" as const,
          note: `Bar receive · ${unit} × ${amount}`,
          at: new Date().toISOString(),
          ref,
        },
        ...s.movements,
      ].slice(0, 200),
    }));
    return { ok: true, added: landed.baseQty };
  },

  sellBar: ({ skuId, sellSize, qty, ref }) => {
    const sku = get().skus.find((s) => s.id === skuId);
    if (!sku) return { ok: false, error: "SKU not found" };
    const sale = applyBarSale({
      onHand: sku.onHand,
      sellSize,
      qty,
      pourMl: sku.standardPourMl ?? DEFAULT_PEK_ML,
      bottleSizeMl: sku.bottleSizeMl,
    });
    if (!sale.ok) return sale;
    set((s) => ({
      skus: s.skus.map((x) =>
        x.id === skuId ? { ...x, onHand: sale.nextOnHand } : x,
      ),
      movements: [
        {
          id: crypto.randomUUID(),
          skuId,
          delta: -sale.drained,
          reason: "pos_sale" as const,
          note: `POS ${sellSize} × ${qty}`,
          at: new Date().toISOString(),
          ref,
        },
        ...s.movements,
      ].slice(0, 200),
    }));
    return { ok: true, drained: sale.drained };
  },
}));

export function lowStockSkus(skus: StockSku[]): StockSku[] {
  return skus.filter((s) => s.onHand <= s.reorderAt);
}

/** Opening · received · reduced · on-hand for one SKU from the movement log. */
export function skuLedgerRollup(
  sku: StockSku,
  movements: StockMovement[],
): SkuLedgerRollup {
  let received = 0;
  let reduced = 0;
  for (const m of movements) {
    if (m.skuId !== sku.id) continue;
    if (m.delta > 0) received += m.delta;
    else if (m.delta < 0) reduced += Math.abs(m.delta);
  }
  received = Math.round(received * 1000) / 1000;
  reduced = Math.round(reduced * 1000) / 1000;
  const opening =
    sku.openingQty != null && Number.isFinite(sku.openingQty)
      ? sku.openingQty
      : Math.round((sku.onHand - received + reduced) * 1000) / 1000;
  return {
    skuId: sku.id,
    opening,
    received,
    reduced,
    onHand: sku.onHand,
  };
}

export function catalogLedgerTotals(
  skus: StockSku[],
  movements: StockMovement[],
): { opening: number; reduced: number; onHand: number; received: number } {
  return skus.reduce(
    (acc, sku) => {
      const r = skuLedgerRollup(sku, movements);
      acc.opening += r.opening;
      acc.reduced += r.reduced;
      acc.onHand += r.onHand;
      acc.received += r.received;
      return acc;
    },
    { opening: 0, reduced: 0, onHand: 0, received: 0 },
  );
}

export function barStockHint(sku: StockSku): string {
  if (!sku.barKind) return `${sku.onHand} ${sku.uom}`;
  if (sku.barKind === "spirit" && sku.bottleSizeMl) {
    const pour = sku.standardPourMl ?? DEFAULT_PEK_ML;
    return formatMenuStockLabel({
      qtyOnHand: sku.onHand,
      sellSize: "pek",
      pourMl: pour,
      bottleSizeMl: sku.bottleSizeMl,
    });
  }
  if (sku.barKind === "beer" && sku.bottlesPerCase) {
    const cases = Math.floor(sku.onHand / sku.bottlesPerCase);
    const rem = sku.onHand % sku.bottlesPerCase;
    return `${sku.onHand} btl · ${cases} cs${rem ? ` +${rem}` : ""}`;
  }
  return `${sku.onHand} ${sku.uom}`;
}

export function spiritPeksLabel(sku: StockSku): string {
  if (!sku.bottleSizeMl) return "";
  return `${peksPerBottle(sku.bottleSizeMl, sku.standardPourMl ?? DEFAULT_PEK_ML)} peks/btl`;
}

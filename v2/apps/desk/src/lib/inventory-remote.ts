import { runCommandRaw, sessionPropertyId } from "./api";
import {
  useInventoryStore,
  type StockMovement,
  type StockSku,
} from "./inventory-store";

type SkuDbRow = {
  id: string;
  code: string;
  name: string;
  category: string;
  base_uom: string;
  opening_qty?: string | number | null;
  on_hand_qty?: string | number | null;
  reorder_level?: string | number | null;
  pack_size?: string | number | null;
  case_size?: string | number | null;
  pour_ml?: string | number | null;
};

type MoveDbRow = {
  id: string;
  sku_id: string;
  kind: string;
  qty_delta: string | number;
  note?: string | null;
  created_at?: string | null;
};

function mapCategory(raw: string): StockSku["category"] {
  if (raw === "bar" || raw === "kitchen" || raw === "housekeeping") return raw;
  return "other";
}

function mapSku(row: SkuDbRow): StockSku {
  const category = mapCategory(row.category);
  const uom = row.base_uom || "ea";
  const barKind =
    category === "bar" ? (uom === "ml" ? "spirit" : "beer") : undefined;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    uom,
    onHand: Number(row.on_hand_qty ?? 0),
    openingQty: Number(row.opening_qty ?? 0),
    reorderAt: Number(row.reorder_level ?? 0),
    category,
    barKind,
    bottleSizeMl: row.pack_size != null ? Number(row.pack_size) : null,
    bottlesPerCase: row.case_size != null ? Number(row.case_size) : null,
    standardPourMl: row.pour_ml != null ? Number(row.pour_ml) : null,
  };
}

function mapMove(row: MoveDbRow): StockMovement {
  const kind = row.kind;
  const reason: StockMovement["reason"] =
    kind === "receive" || kind === "opening"
      ? "purchase"
      : kind === "sale"
        ? "pos_sale"
        : kind === "waste"
          ? "waste"
          : kind === "count"
            ? "count"
            : "adjust";
  return {
    id: row.id,
    skuId: row.sku_id,
    delta: Number(row.qty_delta ?? 0),
    reason,
    note: row.note ?? "",
    at: row.created_at ?? new Date().toISOString(),
  };
}

export async function hydrateInventoryFromApi(): Promise<
  { ok: true; count: number } | { ok: false; error: string }
> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active property" };
  const [skuRes, moveRes] = await Promise.all([
    runCommandRaw<{ skus: SkuDbRow[] }>("inventory.skus.list", { propertyId }),
    runCommandRaw<{ movements: MoveDbRow[] }>("inventory.movements.list", {
      propertyId,
      limit: 200,
    }),
  ]);
  if (!skuRes.ok) return skuRes;
  useInventoryStore.getState().replaceCatalog(
    (skuRes.data.skus ?? []).map(mapSku),
    moveRes.ok ? (moveRes.data.movements ?? []).map(mapMove) : [],
  );
  return { ok: true, count: skuRes.data.skus?.length ?? 0 };
}

export async function persistInventoryMove(input: {
  skuId: string;
  kind: "opening" | "receive" | "sale" | "waste" | "adjust" | "count" | "transfer";
  qtyDelta: number;
  note?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  if (!propertyId) return { ok: false, error: "No active property" };
  if (!/^[0-9a-f-]{36}$/i.test(input.skuId)) {
    return { ok: false, error: "SKU is not yet persisted — save the item first" };
  }
  const res = await runCommandRaw("inventory.move", {
    propertyId,
    skuId: input.skuId,
    kind: input.kind,
    qtyDelta: input.qtyDelta,
    note: input.note ?? null,
    idempotencyKey: crypto.randomUUID(),
  });
  if (!res.ok) return res;
  await hydrateInventoryFromApi();
  return { ok: true };
}

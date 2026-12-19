/**
 * Load live POS catalog from public.menu_items (Innora / Pelbu source of truth)
 * into the API memory store. Demo seed in ensurePosCatalog is only a fallback.
 */
import { queryRaw } from "@hos-v2/db";
import { store, type MenuItemRow } from "./memory-store.js";

const REST_OUTLET = "10000000-0000-4000-8000-0000000000a1";
const BAR_OUTLET = "10000000-0000-4000-8000-0000000000a2";

const hydrated = new Set<string>();

type PublicMenuRow = {
  id: string;
  name: string;
  outlet: string | null;
  category: string | null;
  price_btn: string | number | null;
  prep_station: string | null;
  is_available: boolean | null;
  sell_size: string | null;
  is_popular: boolean | null;
};

function sqlLit(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

function mapCategory(outlet: string | null): string {
  const o = (outlet ?? "").toLowerCase().trim();
  if (o === "bar") return "bar";
  if (o === "cafe" || o === "pastry" || o === "bakery") return "cafe";
  if (o === "room_service" || o === "rs") return "room_service";
  if (o === "banquet") return "banquet";
  return "restaurant";
}

function mapStation(prep: string | null, outlet: string | null): string {
  const p = (prep ?? "").toLowerCase().trim();
  if (p === "bar") return "bar";
  if (p === "bakery" || p === "pastry") return "bakery";
  if (p === "pass" || p === "service") return "pass";
  if (p === "kitchen") return "kitchen";
  const cat = mapCategory(outlet);
  if (cat === "bar") return "bar";
  if (cat === "cafe") return "pass";
  return "kitchen";
}

function mapOutletId(outlet: string | null): string {
  return mapCategory(outlet) === "bar" ? BAR_OUTLET : REST_OUTLET;
}

type V2MenuRow = {
  id: string;
  name: string;
  category: string | null;
  net_price: string | number | null;
  outlet_id: string | null;
  active: boolean | null;
  station: string | null;
  sell_size: string | null;
  inventory_sku_code: string | null;
  barcode: string | null;
};

const SELL_SIZES = new Set(["pek", "bottle", "single", "case"]);

function mapSellSize(
  raw: string | null,
): MenuItemRow["sellSize"] {
  const s = (raw ?? "").toLowerCase().trim();
  if (SELL_SIZES.has(s)) return s as NonNullable<MenuItemRow["sellSize"]>;
  return null;
}

/** Drop hydrate cache after Menu admin upsert so POS picks up edits. */
export function invalidatePosMenuHydration(propertyId: string): void {
  hydrated.delete(propertyId);
}

/**
 * Prefer v2.menu_items, then public.menu_items, then in-memory demo seed.
 * Idempotent per process after a successful non-seed load; pass `force` after menu edits.
 */
export async function hydratePosMenuFromPublicDb(
  propertyId: string,
  opts?: { force?: boolean },
): Promise<{ source: "v2" | "public" | "seed"; count: number }> {
  store.ensurePosCatalog(propertyId);
  if (!opts?.force && hydrated.has(propertyId)) {
    const count = store.menuItems.filter((m) => m.propertyId === propertyId).length;
    /* Stale seed after DB seed landed — refresh instead of serving 27 demo rows. */
    if (count > 30) {
      return { source: "v2", count };
    }
  }

  try {
    const v2rows = (await queryRaw(
      `SELECT id::text AS id, name, category, net_price, outlet_id::text AS outlet_id, active,
              station, sell_size, inventory_sku_code, barcode
       FROM v2.menu_items
       WHERE property_id = ${sqlLit(propertyId)}
         AND coalesce(active, true) = true
       ORDER BY name`,
    )) as V2MenuRow[] | null;

    if (v2rows && v2rows.length > 0) {
      const mapped: Omit<MenuItemRow, "propertyId">[] = v2rows.map((r) => {
        const net = Number(r.net_price ?? 0);
        const cat = (r.category || "restaurant").toLowerCase();
        const station = mapStation(r.station, cat);
        return {
          id: r.id,
          outletId: r.outlet_id && r.outlet_id.length > 0 ? r.outlet_id : mapOutletId(cat),
          name: r.name,
          category: mapCategory(cat),
          station,
          netPrice: Number.isFinite(net) ? net : 0,
          active: r.active !== false,
          eightySixed: r.active === false,
          sellSize: mapSellSize(r.sell_size),
          inventorySkuCode: r.inventory_sku_code?.trim() || null,
          barcode: r.barcode?.trim() || null,
        };
      });
      store.replacePosMenu(propertyId, mapped);
      hydrated.add(propertyId);
      return { source: "v2", count: mapped.length };
    }
  } catch (err) {
    console.error("[pos-menu-hydrate] v2.menu_items load failed", {
      propertyId,
      err: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const rows = (await queryRaw(
      `SELECT id::text AS id, name, outlet, category, price_btn, prep_station,
              is_available, sell_size, is_popular
       FROM public.menu_items
       WHERE property_id = ${sqlLit(propertyId)}
         AND coalesce(is_available, true) = true
       ORDER BY sort_order NULLS LAST, name`,
    )) as PublicMenuRow[] | null;

    if (rows && rows.length > 0) {
      const mapped: Omit<MenuItemRow, "propertyId">[] = rows.map((r) => {
        const net = Number(r.price_btn ?? 0);
        return {
          id: r.id,
          outletId: mapOutletId(r.outlet),
          name: r.name,
          category: mapCategory(r.outlet),
          station: mapStation(r.prep_station, r.outlet),
          netPrice: Number.isFinite(net) ? net : 0,
          active: r.is_available !== false,
          eightySixed: r.is_available === false,
        };
      });
      store.replacePosMenu(propertyId, mapped);
      hydrated.add(propertyId);
      return { source: "public", count: mapped.length };
    }
  } catch (err) {
    console.error("[pos-menu-hydrate] public.menu_items load failed", {
      propertyId,
      err: err instanceof Error ? err.message : String(err),
    });
  }

  /* Keep seed; allow retry next request until a DB catalog loads. */
  const count = store.menuItems.filter((m) => m.propertyId === propertyId).length;
  return { source: "seed", count };
}

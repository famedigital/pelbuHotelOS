/**
 * Bhutan menu library — the predefined dish + bar catalogue flattened into
 * sellable POS rows. Bar spirits become two rows (peg + bottle) that share the
 * liquor SKU as their Stock code so a GRN raises on-hand and either sale drains it.
 */
import { BHUTAN_FOOD_MENU_CATALOG, type MasterFoodMenuItem } from "./bhutan-food-menu.js";
import { BHUTAN_LIQUOR_CATALOG, type MasterLiquorItem } from "./bhutan-liquor-catalog.js";

export type MenuLibraryCategory = "restaurant" | "bar" | "cafe";
export type MenuLibraryStation = "kitchen" | "bar";
export type MenuLibrarySellSize = "pek" | "bottle";

export type MenuLibraryEntry = {
  /** Unique per library row: food sku, or `${liquorSku}:peg` / `${liquorSku}:bottle`. */
  key: string;
  name: string;
  /** Human group shown in the picker (e.g. "Bhutanese", "Duty Free Whisky"). */
  group: string;
  kind: "food" | "drink";
  category: MenuLibraryCategory;
  station: MenuLibraryStation;
  netPrice: number;
  sellSize: MenuLibrarySellSize | null;
  inventorySkuCode: string | null;
  veg: boolean | null;
};

function foodEntry(it: MasterFoodMenuItem): MenuLibraryEntry {
  const cafe = it.category === "Cafe, Tea & Coffee";
  return {
    key: it.sku,
    name: it.name,
    group: it.category,
    kind: "food",
    category: cafe ? "cafe" : "restaurant",
    station: cafe ? "bar" : "kitchen",
    netPrice: it.defaultPrice,
    sellSize: null,
    inventorySkuCode: null,
    veg: it.veg,
  };
}

function liquorEntries(it: MasterLiquorItem): MenuLibraryEntry[] {
  const out: MenuLibraryEntry[] = [];
  if (it.pegMl && it.defaultPegPrice && it.defaultPegPrice > 0) {
    out.push({
      key: `${it.sku}:peg`,
      name: `${it.name} · ${it.pegMl} ml`,
      group: it.category,
      kind: "drink",
      category: "bar",
      station: "bar",
      netPrice: it.defaultPegPrice,
      sellSize: "pek",
      inventorySkuCode: it.sku,
      veg: null,
    });
  }
  out.push({
    key: `${it.sku}:bottle`,
    name: it.name,
    group: it.category,
    kind: "drink",
    category: "bar",
    station: "bar",
    netPrice: it.defaultBottlePrice,
    sellSize: "bottle",
    inventorySkuCode: it.sku,
    veg: null,
  });
  return out;
}

export const BHUTAN_MENU_LIBRARY: readonly MenuLibraryEntry[] = [
  ...BHUTAN_FOOD_MENU_CATALOG.map(foodEntry),
  ...BHUTAN_LIQUOR_CATALOG.flatMap(liquorEntries),
];

const BY_KEY = new Map(BHUTAN_MENU_LIBRARY.map((e) => [e.key, e]));

export function menuLibraryEntry(key: string): MenuLibraryEntry | null {
  return BY_KEY.get(key) ?? null;
}

export function normalizeMenuName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/** True when the property already sells this library row (added from library, or same name typed by hand). */
export function libraryEntryOnMenu(
  entry: MenuLibraryEntry,
  existing: { catalogSkus: ReadonlySet<string>; names: ReadonlySet<string> },
): boolean {
  return existing.catalogSkus.has(entry.key) || existing.names.has(normalizeMenuName(entry.name));
}

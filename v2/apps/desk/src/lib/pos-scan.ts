/** Gokora counter scan: exact barcode / SKU first, then name contains. */

export type PosScanItem = {
  id: string;
  name: string;
  category?: string;
  barcode?: string | null;
  inventorySkuCode?: string | null;
  portion?: string;
  dietary?: readonly string[];
};

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export function posScanHaystack(item: PosScanItem): string {
  return [
    item.name,
    item.barcode ?? "",
    item.inventorySkuCode ?? "",
    item.portion ?? "",
    ...(item.dietary ?? []),
  ]
    .join(" ")
    .toLowerCase();
}

export function filterPosScanItems<T extends PosScanItem>(
  menu: readonly T[],
  query: string,
  category?: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    if (!category) return [...menu];
    return menu.filter((m) => m.category === category);
  }
  return menu.filter((m) => posScanHaystack(m).includes(q));
}

/** Enter on the scan field: exact barcode/SKU wins, else first filtered hit. */
export function resolvePosScanHit<T extends PosScanItem>(
  menu: readonly T[],
  query: string,
): T | null {
  const q = query.trim();
  if (!q) return null;
  const needle = q.toLowerCase();
  const exact = menu.find((m) => {
    const barcode = norm(m.barcode);
    const sku = norm(m.inventorySkuCode);
    return (barcode && barcode === needle) || (sku && sku === needle);
  });
  if (exact) return exact;
  return filterPosScanItems(menu, q)[0] ?? null;
}

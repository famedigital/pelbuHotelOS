export * from "./solo-road-template.js";
export * from "./apply-template.js";
export * from "./stay-source.js";
export * from "./seed-hotels.js";
export * from "./seed-activities.js";

import { CATALOG_ACTIVITY_SEEDS } from "./seed-activities.js";
import { CATALOG_HOTEL_SEEDS } from "./seed-hotels.js";

export function hotelsByDzongkhag(dzongkhag: string) {
  const key = dzongkhag.trim().toLowerCase();
  if (!key) return [...CATALOG_HOTEL_SEEDS];
  return CATALOG_HOTEL_SEEDS.filter(
    (h) =>
      h.dzongkhag.toLowerCase() === key ||
      h.city.toLowerCase() === key ||
      (key === "phuentsholing" &&
        (h.city.toLowerCase() === "phuentsholing" ||
          h.dzongkhag.toLowerCase() === "chhukha")),
  );
}

export function activitiesByCityKey(cityKey: string) {
  const key = cityKey.trim().toLowerCase();
  if (!key) return [...CATALOG_ACTIVITY_SEEDS];
  return CATALOG_ACTIVITY_SEEDS.filter(
    (a) =>
      a.cityKey.toLowerCase().includes(key) ||
      (a.dzongkhag ?? "").toLowerCase().includes(key) ||
      a.slug.includes(key),
  );
}

export function findCatalogHotelByHint(hint: string) {
  const q = hint.trim().toLowerCase();
  if (!q) return null;
  return (
    CATALOG_HOTEL_SEEDS.find((h) => h.name.toLowerCase().includes(q)) ?? null
  );
}

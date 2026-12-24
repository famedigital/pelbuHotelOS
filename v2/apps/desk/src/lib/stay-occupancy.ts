/**
 * Fast Book occupancy labels from adult pax.
 * 1 adult = SGL, 2 or more adults = DBL (same band as rate cards).
 * Missing adults stay unlabeled — never invent SGL/DBL.
 */
export type StayOccupancyCode = "SGL" | "DBL";

export function occupancyCodeFromAdults(
  adults?: number | null,
): StayOccupancyCode | null {
  if (adults == null || !Number.isFinite(Number(adults))) return null;
  const n = Math.floor(Number(adults));
  if (n === 1) return "SGL";
  if (n >= 2) return "DBL";
  return null;
}

export function stayOccupancyCode(stay: {
  adults?: number | null;
}): StayOccupancyCode | null {
  return occupancyCodeFromAdults(stay.adults);
}

/** Append SGL/DBL to a room / category label when occupancy is known. */
export function withOccupancyLabel(
  label: string,
  adults?: number | null,
): string {
  const code = occupancyCodeFromAdults(adults);
  if (!code) return label;
  const base = label.trim();
  if (!base || base === "—") return code;
  if (base.endsWith(` · ${code}`) || base === code) return base;
  return `${base} · ${code}`;
}

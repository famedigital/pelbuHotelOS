/**
 * Short, readable rate-card code from the card name ("Silverpine International" → "SILVER-INTL").
 * Unique against the property's existing codes by appending -2, -3 …
 */
const FILLER = new Set(["THE", "AND", "OF", "FOR", "A", "AN", "RATE", "RATES", "CARD", "PVT", "LTD", "PRIVATE", "LIMITED"]);

const ABBREV: Record<string, string> = {
  INTERNATIONAL: "INTL",
  TOURS: "TOUR",
  TRAVELS: "TRVL",
  TRAVEL: "TRVL",
  TREKS: "TREK",
  HOLIDAYS: "HOL",
  SPECIAL: "SPL",
  CORPORATE: "CORP",
  GOVERNMENT: "GOVT",
  SEASON: "SSN",
};

const MAX_LEN = 20;

export function rateCardCodeFromName(name: string, existingCodes: Iterable<string> = []): string {
  const words = name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length > 0);
  const meaningful = words.filter((w) => !FILLER.has(w));
  const picked = (meaningful.length > 0 ? meaningful : words)
    .slice(0, 3)
    .map((w) => ABBREV[w] ?? (w.length > 6 ? w.slice(0, 6) : w));
  const base = (picked.join("-") || "CARD").slice(0, MAX_LEN).replace(/-+$/, "");

  const taken = new Set(Array.from(existingCodes, (c) => c.trim().toUpperCase()));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_LEN - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, MAX_LEN - 5)}-${Date.now() % 10000}`;
}

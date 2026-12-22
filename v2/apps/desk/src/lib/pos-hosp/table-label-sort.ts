/** Natural table label order: 1, 2, … 9, 10 (not 1, 10, 2). */
export function compareTableLabels(a: string, b: string): number {
  return String(a || "").localeCompare(String(b || ""), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function sortByTableLabel<T>(rows: T[], labelOf: (row: T) => string): T[] {
  return [...rows].sort((x, y) => compareTableLabels(labelOf(x), labelOf(y)));
}

/** Normalize dining area — blank → Floor. */
export function normalizeTableArea(raw: unknown): string {
  const s = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 40);
  return s || "Floor";
}

import type { ReportColumn, ReportRow } from "./types.js";

/**
 * RFC 4180 CSV with a UTF-8 BOM (Excel opens Nu / Dzongkha text correctly) and a
 * formula-injection guard: text cells starting with = + - @ tab or CR are prefixed
 * with an apostrophe. Numbers are written raw (no thousands separators).
 */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

export function csvCell(value: string | number | null | undefined, numeric: boolean): string {
  if (value === null || value === undefined) return "";
  if (numeric && typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  let s = String(value);
  if (!numeric && FORMULA_LEAD.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const NUMERIC = new Set(["int", "qty", "money", "pct"]);

export function reportToCsv(input: {
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow | null;
  /** Leading comment lines (report title, period, property). */
  preamble?: string[];
}): string {
  const lines: string[] = [];
  for (const p of input.preamble ?? []) lines.push(csvCell(p, false));
  lines.push(input.columns.map((c) => csvCell(c.label, false)).join(","));
  const write = (row: ReportRow) =>
    lines.push(
      input.columns.map((c) => csvCell(row[c.key], NUMERIC.has(c.type))).join(","),
    );
  input.rows.forEach(write);
  if (input.totals) write(input.totals);
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

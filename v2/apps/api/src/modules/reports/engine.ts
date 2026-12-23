/**
 * Report engine: typed definitions → one payload shape for the desk viewer and exports.
 * Each definition reads Postgres with property_id taken from the verified session.
 */
import type {
  ReportChart,
  ReportColumn,
  ReportKpi,
  ReportMeta,
  ReportRange,
  ReportRow,
} from "@hos-v2/domain/reports";
import { REPORT_ROW_CAP } from "@hos-v2/domain/reports";

export type ReportRunCtx = {
  propertyId: string;
  range: ReportRange;
  /** Extra filters already validated by the route (outlet, segment…). */
  filters: Readonly<Record<string, string>>;
};

export type ReportRunResult = {
  rows: ReportRow[];
  kpis: Omit<ReportKpi, "compareValue">[];
  chart?: ReportChart | null;
  notes?: string[];
};

export type ReportDefinition = {
  meta: ReportMeta;
  run: (ctx: ReportRunCtx) => Promise<ReportRunResult>;
};

const registry = new Map<string, ReportDefinition>();

export function defineReport(def: ReportDefinition): void {
  if (registry.has(def.meta.id)) throw new Error(`Duplicate report id ${def.meta.id}`);
  registry.set(def.meta.id, def);
}

export function getReport(id: string): ReportDefinition | undefined {
  return registry.get(id);
}

export function listReports(): ReportDefinition[] {
  return [...registry.values()];
}

const NUMERIC_TYPES = new Set(["int", "qty", "money", "pct"]);

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function num(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Postgres numeric arrives as text: coerce declared numeric columns, keep only declared keys + drill key. */
export function shapeRows(
  columns: ReportColumn[],
  raw: ReadonlyArray<Record<string, unknown>>,
  extraKeys: string[] = [],
): ReportRow[] {
  return raw.map((r) => {
    const out: ReportRow = {};
    for (const c of columns) {
      const v = r[c.key];
      if (NUMERIC_TYPES.has(c.type)) {
        out[c.key] = v === null || v === undefined ? null : round2(num(v));
      } else {
        out[c.key] = v === null || v === undefined ? null : String(v);
      }
    }
    for (const k of extraKeys) {
      const v = r[k];
      out[k] = v === null || v === undefined ? null : String(v);
    }
    return out;
  });
}

export function totalsRow(columns: ReportColumn[], rows: ReportRow[]): ReportRow | null {
  if (!columns.some((c) => c.total)) return null;
  const out: ReportRow = {};
  const first = columns.find((c) => !NUMERIC_TYPES.has(c.type));
  for (const c of columns) {
    if (c.total) {
      out[c.key] = round2(rows.reduce((s, r) => s + num(r[c.key]), 0));
    } else {
      out[c.key] = null;
    }
  }
  if (first) out[first.key] = "Total";
  return out;
}

export function sumBy(rows: ReportRow[], key: string): number {
  return round2(rows.reduce((s, r) => s + num(r[key]), 0));
}

export function capRows(rows: ReportRow[]): { rows: ReportRow[]; truncated: boolean } {
  return rows.length > REPORT_ROW_CAP
    ? { rows: rows.slice(0, REPORT_ROW_CAP), truncated: true }
    : { rows, truncated: false };
}

/** Postgres LIMIT one past the cap so truncation is detectable. */
export const SQL_LIMIT = REPORT_ROW_CAP + 1;

export const BACKFILL_NOTE =
  "Some postings in this period predate 23 Dec 2026: their business date is taken from the save time and room nights without a date in the description count on the posting day.";

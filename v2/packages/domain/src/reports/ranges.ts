import type { ReportCompareMode, ReportRange } from "./types.js";

/**
 * Report date ranges. Dates are plain YYYY-MM-DD business dates (Asia/Thimphu).
 * Two year presets: calendar year (Bhutan income year) and Jul–Jun (government
 * fiscal year), both offered because hotels report to both.
 */
export type RangePreset =
  | "today"
  | "yesterday"
  | "mtd"
  | "last_month"
  | "ytd"
  | "fytd"
  | "last_fy"
  | "last_7"
  | "last_30";

export const RANGE_PRESET_LABEL: Record<RangePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last_7: "Last 7 days",
  last_30: "Last 30 days",
  mtd: "Month to date",
  last_month: "Last month",
  ytd: "Year to date (Jan–Dec)",
  fytd: "Fiscal year to date (Jul–Jun)",
  last_fy: "Last fiscal year (Jul–Jun)",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string): boolean {
  if (!ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function toUtc(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(s: string, n: number): string {
  const d = toUtc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

export function daysInclusive(r: ReportRange): number {
  return Math.round((toUtc(r.to).getTime() - toUtc(r.from).getTime()) / 86_400_000) + 1;
}

/** Calendar date in Asia/Thimphu (UTC+6, no DST). */
export function thimphuToday(now: Date = new Date()): string {
  return iso(new Date(now.getTime() + 6 * 3_600_000));
}

function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01`;
}

function lastDayOfMonth(year: number, month1: number): string {
  return iso(new Date(Date.UTC(year, month1, 0)));
}

/** First day (1 Jul) of the fiscal year containing `s`. */
export function fiscalYearStart(s: string): string {
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  return `${m >= 7 ? y : y - 1}-07-01`;
}

/** "FY 2026-27" label for the fiscal year containing `s`. */
export function fiscalYearLabel(s: string): string {
  const start = Number(fiscalYearStart(s).slice(0, 4));
  return `FY ${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function presetRange(preset: RangePreset, today: string): ReportRange {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case "last_7":
      return { from: addDays(today, -6), to: today };
    case "last_30":
      return { from: addDays(today, -29), to: today };
    case "mtd":
      return { from: monthStart(today), to: today };
    case "last_month": {
      const prevEnd = addDays(monthStart(today), -1);
      return { from: monthStart(prevEnd), to: prevEnd };
    }
    case "ytd":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "fytd":
      return { from: fiscalYearStart(today), to: today };
    case "last_fy": {
      const start = fiscalYearStart(today);
      const prevStart = `${Number(start.slice(0, 4)) - 1}-07-01`;
      return { from: prevStart, to: addDays(start, -1) };
    }
  }
}

function shiftYear(s: string, years: number): string {
  const y = Number(s.slice(0, 4)) + years;
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  const last = Number(lastDayOfMonth(y, m).slice(8, 10));
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Comparison window. `prior` = the same number of days immediately before;
 * a whole-month range compares to the whole previous month. `ly` = same dates last year.
 */
export function compareRange(r: ReportRange, mode: ReportCompareMode): ReportRange | null {
  if (mode === "none") return null;
  if (mode === "ly") return { from: shiftYear(r.from, -1), to: shiftYear(r.to, -1) };
  const fromY = Number(r.from.slice(0, 4));
  const fromM = Number(r.from.slice(5, 7));
  const wholeMonth =
    r.from === monthStart(r.from) && r.to === lastDayOfMonth(fromY, fromM);
  if (wholeMonth) {
    const prevEnd = addDays(r.from, -1);
    return { from: monthStart(prevEnd), to: prevEnd };
  }
  const n = daysInclusive(r);
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
}

/** Percent change; null when the base is zero (avoid fake infinities). */
export function deltaPct(current: number, base: number | null | undefined): number | null {
  if (base === null || base === undefined || Math.abs(base) < 0.005) return null;
  return Math.round(((current - base) / Math.abs(base)) * 1000) / 10;
}

export function rangeLabel(r: ReportRange): string {
  return r.from === r.to ? r.from : `${r.from} → ${r.to}`;
}

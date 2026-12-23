/**
 * Report engine contracts shared by the API (definitions + payloads) and the desk
 * (viewer, exports). Every number in a payload is computed on the server.
 */

export type ReportColType = "text" | "date" | "int" | "qty" | "money" | "pct";

export type ReportColumn = {
  key: string;
  label: string;
  type: ReportColType;
  /** Sum this column into the totals row. */
  total?: boolean;
  /** Narrow hint for the desk grid / Excel width. */
  width?: number;
};

export type ReportCategory = "daily" | "revenue" | "ledgers" | "accounting" | "tax" | "fnb" | "stock";

export type ReportTier = "daily" | "finance" | "fnb" | "stock";

export type ReportRangeKind =
  /** Needs from/to. */
  | "range"
  /** Point in time (balances, valuation, aging) — uses `to` as the as-of date. */
  | "as_of";

/** A closed-list filter; the API rejects values outside `options`. */
export type ReportFilter = {
  key: string;
  label: string;
  options: Array<{ value: string; label: string }>;
};

export type ReportMeta = {
  id: string;
  title: string;
  description: string;
  category: ReportCategory;
  tier: ReportTier;
  rangeKind: ReportRangeKind;
  columns: ReportColumn[];
  /** Range comparison (prior period / last year) is meaningful. */
  compare: boolean;
  /** Row key that drills into a stay (booking id) when present. */
  drillKey?: "booking_id";
  filters?: ReportFilter[];
};

export type ReportCompareMode = "none" | "prior" | "ly";

export type ReportRange = { from: string; to: string };

export type ReportKpi = {
  key: string;
  label: string;
  type: ReportColType;
  value: number;
  /** Same KPI over the comparison range, when requested. */
  compareValue?: number | null;
};

export type ReportChart = {
  kind: "bar" | "line" | "donut";
  /** Row key used for the category axis / slice label. */
  x: string;
  /** Row keys plotted as series (money/int). */
  series: string[];
};

export type ReportRow = Record<string, string | number | null>;

export type ReportPayload = {
  meta: ReportMeta;
  range: ReportRange;
  compareRange: ReportRange | null;
  rows: ReportRow[];
  totals: ReportRow | null;
  kpis: ReportKpi[];
  chart: ReportChart | null;
  /** Data-quality notes the viewer must show (backfilled dates, missing tables…). */
  notes: string[];
  /** Rows were cut at the server cap. */
  truncated: boolean;
  generatedAt: string;
  property: { id: string; name: string; tpn: string | null };
};

export type ReportCatalogEntry = Pick<
  ReportMeta,
  "id" | "title" | "description" | "category" | "tier" | "rangeKind" | "compare" | "filters"
>;

export const REPORT_ROW_CAP = 5000;

export const REPORT_CATEGORY_LABEL: Record<ReportCategory, string> = {
  daily: "Daily",
  revenue: "Revenue",
  ledgers: "Ledgers",
  accounting: "Accounting",
  tax: "Tax",
  fnb: "F&B",
  stock: "Stock",
};

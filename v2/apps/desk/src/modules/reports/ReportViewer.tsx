import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState, GlassPanel, KpiCard } from "@hos-v2/ui";
import {
  deltaPct,
  presetRange,
  RANGE_PRESET_LABEL,
  type RangePreset,
  type ReportCatalogEntry,
  type ReportColumn,
  type ReportCompareMode,
  type ReportPayload,
  type ReportRow,
} from "@hos-v2/domain/reports";
import { fetchReport } from "../../lib/reports/reports-api";
import { formatReportValue, isNumericType, periodText, thimphuStamp } from "../../lib/reports/report-format";
import { downloadReportCsv } from "../../lib/reports/export-csv";
import { printReports } from "../../lib/reports/export-pdf";
import { useFrontOfficeStore } from "../../lib/front-office-store";

const ReportChart = lazy(() => import("./ReportChart"));

const RANGE_PRESETS: RangePreset[] = ["today", "yesterday", "last_7", "mtd", "last_month", "last_30", "ytd", "fytd", "last_fy"];
const ROW_PAGE = 300;

export type ReportViewState = {
  preset: RangePreset | "custom";
  from: string;
  to: string;
  compare: ReportCompareMode;
  filters: Record<string, string>;
};

export function initialViewState(entry: ReportCatalogEntry, businessDate: string): ReportViewState {
  if (entry.rangeKind === "as_of") {
    return { preset: "custom", from: businessDate, to: businessDate, compare: "none", filters: {} };
  }
  const preset = entry.category === "daily" ? "today" : "mtd";
  const r = presetRange(preset, businessDate);
  return { preset, from: r.from, to: r.to, compare: entry.compare ? "prior" : "none", filters: {} };
}

type SortState = { key: string; dir: 1 | -1 } | null;

function compareCells(a: ReportRow, b: ReportRow, col: ReportColumn): number {
  const x = a[col.key];
  const y = b[col.key];
  if (x === y) return 0;
  if (x === null || x === undefined || x === "") return 1;
  if (y === null || y === undefined || y === "") return -1;
  if (isNumericType(col.type)) return Number(x) - Number(y);
  return String(x).localeCompare(String(y), "en", { numeric: true });
}

function kpiDelta(value: number, compareValue: number | null | undefined, type: ReportColumn["type"]): string | undefined {
  if (compareValue === undefined) return undefined;
  if (compareValue === null) return "No comparison data";
  const d = deltaPct(value, compareValue);
  const base = `vs ${formatReportValue(compareValue, type)}`;
  if (d === null) return base;
  return `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}% ${base}`;
}

function SkeletonBlock({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-[color-mix(in_srgb,var(--hos-ink)_8%,transparent)] ${className}`} />;
}

export function ReportViewer({
  entry,
  businessDate,
  state,
  onStateChange,
  favourite,
  onToggleFavourite,
}: {
  entry: ReportCatalogEntry;
  businessDate: string;
  state: ReportViewState;
  onStateChange: (next: ReportViewState) => void;
  favourite: boolean;
  onToggleFavourite: () => void;
}) {
  const [payload, setPayload] = useState<ReportPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<"xlsx" | null>(null);
  const [sort, setSort] = useState<SortState>(null);
  const [needle, setNeedle] = useState("");
  const [limit, setLimit] = useState(ROW_PAGE);
  const [draft, setDraft] = useState({ from: state.from, to: state.to });
  const reqRef = useRef<AbortController | null>(null);
  const openStay = useFrontOfficeStore((s) => s.openStay);

  useEffect(() => setDraft({ from: state.from, to: state.to }), [state.from, state.to]);

  const filterKey = JSON.stringify(
    Object.entries(state.filters)
      .filter(([, v]) => v)
      .sort(([a], [b]) => a.localeCompare(b)),
  );

  const load = useCallback(() => {
    const filters = Object.fromEntries(JSON.parse(filterKey) as Array<[string, string]>);
    reqRef.current?.abort();
    const ctrl = new AbortController();
    reqRef.current = ctrl;
    setLoading(true);
    setError(null);
    void fetchReport(
      entry.id,
      { from: state.from, to: state.to, compare: state.compare, filters },
      ctrl.signal,
    ).then((res) => {
      if (ctrl.signal.aborted) return;
      setLoading(false);
      if (!res.ok) {
        if (res.error === "ABORTED") return;
        setError(res.error);
        toast.error(`${entry.title} failed`, { description: res.error });
        return;
      }
      setPayload(res.data);
      setLimit(ROW_PAGE);
    });
  }, [entry.id, entry.title, state.from, state.to, state.compare, filterKey]);

  useEffect(() => {
    setPayload(null);
    setSort(null);
    setNeedle("");
  }, [entry.id]);

  useEffect(() => {
    load();
    return () => reqRef.current?.abort();
  }, [load]);

  const visibleRows = useMemo(() => {
    if (!payload) return [];
    let rows = payload.rows;
    const q = needle.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) =>
        payload.meta.columns.some((c) => String(r[c.key] ?? "").toLowerCase().includes(q)),
      );
    }
    if (sort) {
      const col = payload.meta.columns.find((c) => c.key === sort.key);
      if (col) rows = [...rows].sort((a, b) => compareCells(a, b, col) * sort.dir);
    }
    return rows;
  }, [payload, needle, sort]);

  const setPreset = (preset: RangePreset) => {
    const r = presetRange(preset, businessDate);
    onStateChange({ ...state, preset, from: r.from, to: r.to });
  };

  const applyCustom = () => {
    const from = entry.rangeKind === "as_of" ? draft.to : draft.from;
    if (!draft.to || !from) {
      toast.error("Pick a date first");
      return;
    }
    if (from > draft.to) {
      toast.error("Start date is after end date");
      return;
    }
    onStateChange({ ...state, preset: "custom", from, to: draft.to });
  };

  const drill = (row: ReportRow) => {
    if (!payload?.meta.drillKey) return;
    const id = row[payload.meta.drillKey];
    if (typeof id !== "string" || !id) return;
    const loaded = useFrontOfficeStore.getState().stays.some((s) => s.id === id);
    if (!loaded) {
      toast.message("Stay is outside the loaded desk window", {
        description: "Search it from Reservations to open its folio.",
      });
      return;
    }
    openStay(id);
  };

  const exportExcel = async () => {
    if (!payload) return;
    setExporting("xlsx");
    try {
      const { downloadReportExcel } = await import("../../lib/reports/export-excel");
      await downloadReportExcel([payload]);
      toast.success("Excel downloaded", { description: `${payload.rows.length} rows · ${payload.meta.title}` });
    } catch (err) {
      console.error("[reports] excel export failed", { report: payload.meta.id, err });
      toast.error("Excel export failed", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setExporting(null);
    }
  };

  const exportCsv = () => {
    if (!payload) return;
    try {
      downloadReportCsv(payload);
      toast.success("CSV downloaded");
    } catch (err) {
      console.error("[reports] csv export failed", { report: payload.meta.id, err });
      toast.error("CSV export failed", { description: err instanceof Error ? err.message : String(err) });
    }
  };

  const print = () => {
    if (!payload) return;
    try {
      printReports([payload]);
    } catch (err) {
      console.error("[reports] print failed", { report: payload.meta.id, err });
      toast.error("Print failed", { description: err instanceof Error ? err.message : String(err) });
    }
  };

  const cols = payload?.meta.columns ?? [];
  const canExport = !!payload && !loading;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="report-viewer">
      <GlassPanel className="p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-lg font-bold text-[var(--hos-ink)]">{entry.title}</h2>
              <button
                type="button"
                onClick={onToggleFavourite}
                aria-pressed={favourite}
                aria-label={favourite ? "Remove from favourites" : "Add to favourites"}
                className="rounded-md px-1.5 text-base leading-none text-[var(--hos-brass)] hover:bg-[color-mix(in_srgb,var(--hos-brass)_12%,transparent)]"
              >
                {favourite ? "★" : "☆"}
              </button>
              {payload?.truncated ? <Badge tone="danger">Cut at server limit</Badge> : null}
            </div>
            <p className="m-0 mt-0.5 max-w-3xl text-xs text-[var(--hos-ink-3)]">{entry.description}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void exportExcel()} disabled={!canExport || exporting !== null} data-testid="report-export-xlsx">
              {exporting === "xlsx" ? "Building…" : "Excel"}
            </Button>
            <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!canExport} data-testid="report-export-csv">
              CSV
            </Button>
            <Button size="sm" variant="secondary" onClick={print} disabled={!canExport} data-testid="report-export-pdf">
              Print / PDF
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          {entry.rangeKind === "range" ? (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Period">
              {RANGE_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    state.preset === p
                      ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_12%,transparent)] text-[var(--hos-ink)]"
                      : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)]"
                  }`}
                >
                  {RANGE_PRESET_LABEL[p]}
                </button>
              ))}
            </div>
          ) : null}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              applyCustom();
            }}
          >
            {entry.rangeKind === "range" ? (
              <label className="flex flex-col text-[10px] font-semibold uppercase text-[var(--hos-ink-3)]">
                From
                <input
                  type="date"
                  value={draft.from}
                  max={businessDate}
                  onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                  className="hos-num mt-0.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
                />
              </label>
            ) : null}
            <label className="flex flex-col text-[10px] font-semibold uppercase text-[var(--hos-ink-3)]">
              {entry.rangeKind === "as_of" ? "As of" : "To"}
              <input
                type="date"
                value={draft.to}
                max={businessDate}
                onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                className="hos-num mt-0.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
              />
            </label>
            <Button size="sm" variant="secondary" type="submit">
              Apply
            </Button>
          </form>
          {entry.compare ? (
            <label className="flex flex-col text-[10px] font-semibold uppercase text-[var(--hos-ink-3)]">
              Compare
              <select
                value={state.compare}
                onChange={(e) => onStateChange({ ...state, compare: e.target.value as ReportCompareMode })}
                className="mt-0.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
              >
                <option value="none">No comparison</option>
                <option value="prior">Prior period</option>
                <option value="ly">Same period last year</option>
              </select>
            </label>
          ) : null}
          {(entry.filters ?? []).map((f) => (
            <label key={f.key} className="flex flex-col text-[10px] font-semibold uppercase text-[var(--hos-ink-3)]">
              {f.label}
              <select
                value={state.filters[f.key] ?? ""}
                onChange={(e) => onStateChange({ ...state, filters: { ...state.filters, [f.key]: e.target.value } })}
                className="mt-0.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
              >
                <option value="">All</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <Button size="sm" variant="secondary" onClick={load} disabled={loading} className="ml-auto">
            {loading ? "Loading…" : "Refresh"}
          </Button>
        </div>
        {payload ? (
          <p className="m-0 mt-2 text-[11px] text-[var(--hos-ink-3)]">
            {periodText(payload)} · {payload.property.name} · generated {thimphuStamp(payload.generatedAt)}
          </p>
        ) : null}
      </GlassPanel>

      {error && !loading ? (
        <EmptyState
          title="This report could not load"
          description={error}
          action={
            <Button size="sm" onClick={load}>
              Try again
            </Button>
          }
        />
      ) : null}

      {loading && !payload ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonBlock key={i} className="h-20" />
            ))}
          </div>
          <SkeletonBlock className="h-64" />
        </div>
      ) : null}

      {payload && !error ? (
        <div className={`flex flex-col gap-3 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {payload.kpis.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-testid="report-kpis">
              {payload.kpis.map((k) => (
                <KpiCard
                  key={k.key}
                  label={k.label}
                  value={formatReportValue(k.value, k.type)}
                  delta={kpiDelta(k.value, k.compareValue, k.type)}
                />
              ))}
            </div>
          ) : null}

          {payload.notes.length > 0 ? (
            <div className="rounded-xl border border-[color-mix(in_srgb,var(--hos-brass)_45%,transparent)] bg-[color-mix(in_srgb,var(--hos-brass)_8%,var(--hos-cell))] px-3 py-2 text-xs text-[var(--hos-ink-2)]">
              {payload.notes.map((n, i) => (
                <p key={i} className="m-0 py-0.5">
                  {n}
                </p>
              ))}
            </div>
          ) : null}

          {payload.chart && payload.rows.length > 1 ? (
            <GlassPanel className="p-3">
              <Suspense fallback={<SkeletonBlock className="h-64" />}>
                <ReportChart spec={payload.chart} rows={payload.rows} columns={payload.meta.columns} />
              </Suspense>
            </GlassPanel>
          ) : null}

          {payload.rows.length === 0 ? (
            <EmptyState title="No records for this period" description="Try a wider date range or a different filter." />
          ) : (
            <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hos-line)] px-3 py-2">
                <input
                  type="search"
                  value={needle}
                  onChange={(e) => setNeedle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setNeedle("");
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Find in rows"
                  aria-label="Find in report rows"
                  className="w-56 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1 text-xs text-[var(--hos-ink)]"
                />
                <span className="text-[11px] text-[var(--hos-ink-3)]">
                  {visibleRows.length === payload.rows.length
                    ? `${payload.rows.length} rows`
                    : `${visibleRows.length} of ${payload.rows.length} rows`}
                  {payload.meta.drillKey ? " · click a row to open the stay" : ""}
                </span>
              </div>
              <div className="max-h-[62vh] overflow-auto">
                <table className="w-full border-collapse text-left text-xs" data-testid="report-table">
                  <thead className="sticky top-0 z-[1] bg-[var(--hos-cell)]">
                    <tr className="border-b border-[var(--hos-line)]">
                      {cols.map((c) => {
                        const active = sort?.key === c.key;
                        return (
                          <th
                            key={c.key}
                            scope="col"
                            aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
                            className={`whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)] ${
                              isNumericType(c.type) ? "text-right" : ""
                            }`}
                          >
                            <button
                              type="button"
                              className="uppercase"
                              onClick={() =>
                                setSort((s) =>
                                  s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 },
                                )
                              }
                            >
                              {c.label}
                              {active ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.slice(0, limit).map((row, i) => {
                      const drillable = !!payload.meta.drillKey && typeof row[payload.meta.drillKey] === "string";
                      return (
                        <tr
                          key={i}
                          onClick={drillable ? () => drill(row) : undefined}
                          className={`border-b border-[var(--hos-line)] ${
                            drillable ? "cursor-pointer hover:bg-[color-mix(in_srgb,var(--hos-primary)_6%,transparent)]" : ""
                          }`}
                        >
                          {cols.map((c) => {
                            const v = row[c.key];
                            const numeric = isNumericType(c.type);
                            const neg = numeric && typeof v === "number" && v < 0;
                            return (
                              <td
                                key={c.key}
                                className={`px-3 py-1.5 font-medium ${numeric ? "hos-num whitespace-nowrap text-right" : ""} ${
                                  neg ? "text-[var(--hos-danger)]" : "text-[var(--hos-ink)]"
                                }`}
                              >
                                {formatReportValue(v, c.type)}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                  {payload.totals && !needle ? (
                    <tfoot className="sticky bottom-0 bg-[var(--hos-cell)]">
                      <tr className="border-t-2 border-[var(--hos-ink)]">
                        {cols.map((c) => (
                          <td
                            key={c.key}
                            className={`px-3 py-2 font-bold text-[var(--hos-ink)] ${
                              isNumericType(c.type) ? "hos-num whitespace-nowrap text-right" : ""
                            }`}
                          >
                            {formatReportValue(payload.totals?.[c.key], c.type)}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
              {visibleRows.length > limit ? (
                <div className="border-t border-[var(--hos-line)] p-2 text-center">
                  <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + ROW_PAGE * 4)}>
                    Show more ({visibleRows.length - limit} hidden)
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

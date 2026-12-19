import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { runCommandRaw, sessionPropertyId } from "../lib/api";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  GlassPanel,
  KpiCard,
  ModuleFrame,
  StatusLegend,
} from "@hos-v2/ui";
import { DRC_REPORTS, useFiscalStore } from "../lib/fiscal-store";
import { useFrontOfficeStore } from "../lib/front-office-store";
import { useExtrasStore } from "../lib/extras-store";
import {
  buildExpenseGlance,
  buildExpenseRows,
  buildIncomeGlance,
  buildIncomeRows,
  defaultPeriod,
  type MoneyFilter,
} from "../lib/finance-reports";
import { formatNu } from "../lib/front-office-store";
import { PaidUnpaidBar } from "./PaidUnpaidBar";
import { IntelligenceHub } from "./IntelligenceHub";

export function ReportsPage() {
  const reduce = useReducedMotion();
  const [searchParams] = useSearchParams();
  const intelParam = searchParams.get("intel");
  const [studio, setStudio] = useState<"intelligence" | "drc" | "ops">(
    intelParam ? "intelligence" : "intelligence",
  );
  const [, startOps] = useTransition();
  const [opsReport, setOpsReport] = useState("pos_sales");
  const [opsRows, setOpsRows] = useState<Array<Record<string, unknown>>>([]);
  const [opsError, setOpsError] = useState<string | null>(null);
  const period = defaultPeriod();
  const [from] = useState(period.from);
  const [to] = useState(period.to);
  const OPS_REPORTS = [
    { id: "pos_sales", label: "POS sales summary" },
    { id: "z_report", label: "Z-report / tenders" },
    { id: "purchase_register", label: "Purchase register" },
    { id: "stock_valuation", label: "Stock valuation" },
    { id: "stock_movements", label: "Stock movements" },
    { id: "food_cost", label: "Food cost" },
    { id: "void_discount", label: "Voids & discounts" },
    { id: "ap_aging", label: "AP aging" },
    { id: "gst_sales", label: "GST sales pack" },
    { id: "gst_purchase", label: "GST purchase pack" },
    { id: "trial_balance", label: "Trial balance" },
  ] as const;

  const loadOps = useCallback(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      setOpsRows([]);
      setOpsError("No active property selected.");
      return;
    }
    startOps(async () => {
      setOpsError(null);
      const res = await runCommandRaw<{ rows: Array<Record<string, unknown>> }>("reports.run", {
        propertyId,
        reportId: opsReport,
        date: to,
        from,
        to,
      });
      if (!res.ok) {
        setOpsError(res.error);
        setOpsRows([]);
        toast.error("Report failed", { description: res.error });
        return;
      }
      setOpsRows(res.data.rows ?? []);
    });
  }, [from, to, opsReport]);

  useEffect(() => {
    if (studio === "ops") loadOps();
  }, [studio, loadOps]);

  const exportOpsCsv = () => {
    if (opsRows.length === 0) {
      toast.error("No rows to export");
      return;
    }
    const keys = Object.keys(opsRows[0] ?? {});
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [keys.join(","), ...opsRows.map((r) => keys.map((k) => esc(r[k])).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${opsReport}-${from}-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${opsRows.length} rows`);
  };
  const selectedReport = useFiscalStore((s) => s.selectedReport);
  const setSelectedReport = useFiscalStore((s) => s.setSelectedReport);
  const reportPayload = useFiscalStore((s) => s.reportPayload);
  const purchases = useFiscalStore((s) => s.purchases);
  const payload = reportPayload(selectedReport);
  const meta = DRC_REPORTS.find((r) => r.id === selectedReport)!;
  const stays = useFrontOfficeStore((s) => s.stays);
  const fiscalDocs = useExtrasStore((s) => s.fiscalDocs);

  const filter: MoneyFilter = useMemo(
    () => ({ from, to, query: "", status: "all", dept: "all" }),
    [from, to],
  );
  const income = useMemo(
    () => buildIncomeRows({ stays, fiscalDocs, filter }),
    [stays, fiscalDocs, filter],
  );
  const expenses = useMemo(
    () => buildExpenseRows({ purchases, filter }),
    [purchases, filter],
  );
  const incomeGlance = useMemo(() => buildIncomeGlance(income), [income]);
  const expenseGlance = useMemo(() => buildExpenseGlance(expenses), [expenses]);

  return (
    <ModuleFrame
      title="Reports Studio"
      description="Intelligence · Postgres ops reports · 16 DRC reports"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusLegend
            dense
            className="hidden md:flex"
            items={[
              { id: "intel", label: "Intel", swatch: "var(--hos-brass)" },
              { id: "drc", label: "DRC", swatch: "var(--hos-primary)" },
              { id: "live", label: "Postgres", swatch: "var(--hos-emerald)" },
            ]}
          />
          <Button
            size="sm"
            variant={studio === "intelligence" ? "primary" : "secondary"}
            onClick={() => setStudio("intelligence")}
            data-testid="reports-studio-intelligence"
          >
            Intelligence
          </Button>
          <Button
            size="sm"
            variant={studio === "drc" ? "primary" : "secondary"}
            onClick={() => setStudio("drc")}
            data-testid="reports-studio-drc"
          >
            DRC pack
          </Button>
          <Button
            size="sm"
            variant={studio === "ops" ? "primary" : "secondary"}
            onClick={() => setStudio("ops")}
            data-testid="reports-studio-ops"
          >
            Ops / POS
          </Button>
          {studio === "ops" ? (
            <Button size="sm" onClick={exportOpsCsv}>
              Export CSV
            </Button>
          ) : null}
          {studio === "drc" ? (
            <Button
              size="sm"
              onClick={() => {
                const csv = payload.rows
                  .map((row) =>
                    row
                      .map((cell) => {
                        const s = String(cell ?? "");
                        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                      })
                      .join(","),
                  )
                  .join("\n");
                const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `${meta.id}-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                toast.success(`Exported ${meta.title}`, {
                  description: `${payload.rows.length} rows downloaded as CSV`,
                });
              }}
            >
              Export CSV
            </Button>
          ) : null}
        </div>
      }
    >
    <div className="flex flex-col gap-4">
      {studio === "intelligence" ? (
        <IntelligenceHub
          initialTab={
            intelParam === "guests" || intelParam === "ops" || intelParam === "agents"
              ? intelParam
              : "agents"
          }
        />
      ) : null}

      {studio === "ops" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr]">
          <GlassPanel className="max-h-[640px] overflow-auto p-2.5">
            {OPS_REPORTS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setOpsReport(r.id)}
                className={`mb-1.5 w-full rounded-xl border px-3 py-2.5 text-left text-xs font-semibold ${
                  opsReport === r.id
                    ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,transparent)]"
                    : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
                }`}
              >
                {r.label}
              </button>
            ))}
          </GlassPanel>
          <GlassPanel className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-lg font-bold text-[var(--hos-ink)]">
                {OPS_REPORTS.find((r) => r.id === opsReport)?.label ?? opsReport}
              </h2>
              <Badge tone="muted">Postgres</Badge>
            </div>
            <p className="mt-1 text-xs text-[var(--hos-ink-3)]">
              {from} → {to}
            </p>
            {opsError ? (
              <p className="mt-3 text-xs text-[var(--hos-danger)]">{opsError}</p>
            ) : opsRows.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--hos-ink-3)]">No rows for this period.</p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                      {Object.keys(opsRows[0] ?? {}).map((k) => (
                        <th key={k} className="px-3 py-2 font-semibold">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {opsRows.map((row, i) => (
                      <tr key={i} className="border-b border-[var(--hos-line)]">
                        {Object.keys(opsRows[0] ?? {}).map((k) => (
                          <td key={k} className="px-3 py-2 font-medium text-[var(--hos-ink)]">
                            {String(row[k] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassPanel>
        </div>
      ) : null}

      {studio === "drc" ? (
      <>
      <GlassPanel className="p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xs font-bold uppercase tracking-wider text-[var(--hos-ink-3)]">
            Period glance · {from} → {to}
          </strong>
          <span className="text-[10px] text-[var(--hos-ink-3)]">Tap a KPI to open Finance</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Link to="/finance?tab=income" className="no-underline">
            <KpiCard
              label="Bookings"
              value={incomeGlance.bookings}
              delta="Income tab"
            />
          </Link>
          <Link to="/finance?tab=income" className="no-underline">
            <KpiCard
              label="Income"
              value={formatNu(incomeGlance.income)}
              delta="Collected + dues"
            />
          </Link>
          <Link to="/finance?tab=income" className="no-underline">
            <KpiCard
              label="Dues"
              value={formatNu(incomeGlance.dues)}
              delta="Unpaid + partial"
            />
          </Link>
          <Link to="/finance?tab=expense" className="no-underline">
            <KpiCard
              label="Expenses"
              value={formatNu(expenseGlance.expense)}
              delta={`${expenseGlance.count} bills`}
            />
          </Link>
        </div>
        <PaidUnpaidBar
          className="mt-3"
          paid={incomeGlance.collected}
          unpaid={incomeGlance.dues}
        />
      </GlassPanel>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Reports" value={16} delta="DRC standard" />
        <KpiCard label="Selected" value={`#${meta.no}`} delta={meta.title} />
        <KpiCard label="Live source" value="RAM" delta="FO + POS + Till" />
        <KpiCard label="Format" value="A4 / 80mm" delta="Thermal ready" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        <GlassPanel className="max-h-[640px] overflow-auto p-2.5">
          {DRC_REPORTS.map((r) => (
            <motion.button
              key={r.id}
              type="button"
              whileTap={reduce ? undefined : { scale: 0.98 }}
              onClick={() => setSelectedReport(r.id)}
              className={`mb-1.5 w-full rounded-xl border px-3 py-2.5 text-left ${
                selectedReport === r.id
                  ? "border-[var(--hos-primary)] bg-[color-mix(in_srgb,var(--hos-primary)_10%,transparent)]"
                  : "border-[var(--hos-line)] bg-[var(--hos-cell)]"
              }`}
            >
              <div className="text-[10px] font-bold text-[var(--hos-primary)]">
                #{r.no}
              </div>
              <div className="text-xs font-semibold text-[var(--hos-ink)]">{r.title}</div>
              <div className="text-[10px] text-[var(--hos-ink-3)]">{r.description}</div>
            </motion.button>
          ))}
        </GlassPanel>

        <GlassPanel className="p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-lg font-bold text-[var(--hos-ink)]">{meta.title}</h2>
            <Badge tone="muted">DRC</Badge>
          </div>
          <p className="mt-1 text-xs text-[var(--hos-ink-3)]">{payload.headline}</p>
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
            <table className="w-full text-left text-xs">
              <tbody>
                {payload.rows.map((row, i) => (
                  <tr
                    key={i}
                    className={
                      i === 0
                        ? "border-b border-[var(--hos-line)] text-[10px] uppercase text-[var(--hos-ink-3)]"
                        : "border-b border-[var(--hos-line)]"
                    }
                  >
                    {row.map((cell, j) => (
                      <td
                        key={j}
                        className={`px-3 py-2 ${i === 0 ? "font-semibold" : "font-medium text-[var(--hos-ink)]"}`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassPanel>
      </div>
      </>
      ) : null}
    </div>
    </ModuleFrame>
  );
}

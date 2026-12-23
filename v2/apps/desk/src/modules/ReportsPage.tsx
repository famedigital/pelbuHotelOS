import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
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
import { ReportsHub } from "./reports/ReportsHub";

export function ReportsPage() {
  const reduce = useReducedMotion();
  const [searchParams] = useSearchParams();
  const intelParam = searchParams.get("intel");
  const [studio, setStudio] = useState<"reports" | "intelligence" | "drc">(
    intelParam ? "intelligence" : "reports",
  );
  const period = defaultPeriod();
  const [from] = useState(period.from);
  const [to] = useState(period.to);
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
      description="Financial & operating reports from posted server records · Excel, CSV, PDF"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusLegend
            dense
            className="hidden md:flex"
            items={[
              { id: "live", label: "Postgres", swatch: "var(--hos-emerald)" },
              { id: "intel", label: "Intel", swatch: "var(--hos-brass)" },
              { id: "drc", label: "DRC", swatch: "var(--hos-primary)" },
            ]}
          />
          <Button
            size="sm"
            variant={studio === "reports" ? "primary" : "secondary"}
            onClick={() => setStudio("reports")}
            data-testid="reports-studio-reports"
          >
            Reports
          </Button>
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
      {studio === "reports" ? <ReportsHub /> : null}

      {studio === "intelligence" ? (
        <IntelligenceHub
          initialTab={
            intelParam === "guests" || intelParam === "ops" || intelParam === "agents"
              ? intelParam
              : "agents"
          }
        />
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

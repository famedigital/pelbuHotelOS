import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  GlassPanel,
  SheetFrame,
  SheetGrid,
  SheetMoreMenu,
  SheetRibbon,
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

  const exportDrcCsv = () => {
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
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Reports"
        tabs={[
          { id: "reports", label: "Reports" },
          { id: "intelligence", label: "Intelligence" },
          { id: "drc", label: "DRC pack" },
        ]}
        tab={studio}
        onTab={(id) => setStudio(id as typeof studio)}
        chips={
          studio === "drc" ? (
            <>
              <span className="hos-sheet-chip">Bookings {incomeGlance.bookings}</span>
              <span className="hos-sheet-chip">Income {formatNu(incomeGlance.income)}</span>
              <span className="hos-sheet-chip">Dues {formatNu(incomeGlance.dues)}</span>
              <span className="hos-sheet-chip">Expenses {formatNu(expenseGlance.expense)}</span>
            </>
          ) : undefined
        }
        more={
          studio === "drc" ? (
            <SheetMoreMenu items={[{ id: "csv", label: "Export CSV", onSelect: exportDrcCsv }]} />
          ) : undefined
        }
        primary={
          studio === "drc" ? (
            <Button size="sm" onClick={exportDrcCsv}>
              Export CSV
            </Button>
          ) : undefined
        }
      />
      <SheetGrid>
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2">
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
      <div className="flex flex-wrap items-center gap-3">
        <PaidUnpaidBar
          paid={incomeGlance.collected}
          unpaid={incomeGlance.dues}
        />
        <span className="text-[11px] text-[var(--hos-ink-3)]">
          Period {from} → {to} · DRC #{meta.no} {meta.title}
        </span>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-[280px_1fr]">
        <GlassPanel className="min-h-0 overflow-auto p-2">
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

        <GlassPanel className="min-h-0 overflow-auto p-3">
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
      </SheetGrid>
    </SheetFrame>
  );
}

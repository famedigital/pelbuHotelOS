import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import {
  INCOME_DEPT_LABEL,
  INCOME_FILTER_DEPTS,
  parseIncomeDept,
  resolveIncomeDept,
  summarizeIncome,
  type IncomeFilterDept,
  type IncomeMode,
  type IncomeRow,
} from "@hos-v2/domain";
import { fetchIncome } from "../../lib/finance-books-api";
import { PaidUnpaidBar } from "../PaidUnpaidBar";
import { LoadError, SkeletonRows, TableShell, TD, TH, csv, nu, useServerData } from "./finance-ui";

const STATUS_TONE: Record<IncomeRow["status"], "success" | "vip" | "danger" | "muted" | "default"> = {
  paid: "success",
  partial: "vip",
  unpaid: "danger",
  posted: "default",
  not_invoiced: "vip",
};

const STATUS_LABEL: Record<IncomeRow["status"], string> = {
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  posted: "Invoiced",
  not_invoiced: "Not invoiced",
};

const DEPT_CHIPS: Array<{ id: IncomeFilterDept | "all"; label: string }> = [
  { id: "all", label: "All" },
  ...INCOME_FILTER_DEPTS.map((id) => ({ id, label: INCOME_DEPT_LABEL[id] })),
];

export function parseIncomeMode(raw: string | null): IncomeMode {
  return raw === "tax_invoice" ? "tax_invoice" : "folio";
}

export function IncomeTab({ from, to }: { from: string; to: string }) {
  const [params, setParams] = useSearchParams();
  const mode = parseIncomeMode(params.get("mode"));
  const dept = parseIncomeDept(params.get("dept"));
  const [query, setQuery] = useState("");
  const income = useServerData(() => fetchIncome(mode, from, to), [mode, from, to]);

  const setMode = (next: IncomeMode) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "folio") p.delete("mode");
        else p.set("mode", next);
        return p;
      },
      { replace: true },
    );

  const setDept = (next: IncomeFilterDept | "all") =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "all") p.delete("dept");
        else p.set("dept", next);
        return p;
      },
      { replace: true },
    );

  const periodRows = useMemo(() => {
    const raw = income.data?.mode === mode ? (income.data.rows ?? []) : [];
    return raw.map((r) => ({ ...r, dept: resolveIncomeDept(r) }));
  }, [income.data, mode]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return periodRows.filter((r) => {
      if (dept !== "all" && r.dept !== dept) return false;
      if (!q) return true;
      return `${r.ref} ${r.party} ${r.description}`.toLowerCase().includes(q);
    });
  }, [periodRows, query, dept]);

  const summary = income.data?.mode === mode ? summarizeIncome(mode, rows) : null;
  const deptTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of periodRows) m.set(r.dept, (m.get(r.dept) ?? 0) + r.total);
    return m;
  }, [periodRows]);
  const notInvoiced = mode === "folio" ? rows.filter((r) => r.status === "not_invoiced") : [];
  const notInvoicedTotal = notInvoiced.reduce((s, r) => s + r.total, 0);
  const deptLabel = dept === "all" ? "All" : INCOME_DEPT_LABEL[dept];

  function exportRows() {
    const res = csv(
      `income-${mode}-${dept}-${from}_${to}.csv`,
      ["Date", "Ref", "Department", "Party", "Description", "Net", "SC", "GST", "Total", "Paid", "Open", "Status"],
      rows.map((r) => [
        r.date,
        r.ref,
        INCOME_DEPT_LABEL[r.dept],
        r.party,
        r.description,
        r.net,
        r.sc,
        r.gst,
        r.total,
        r.paid,
        r.open,
        r.status,
      ]),
    );
    toast.success(`Exported ${res.rows} rows`, { description: res.filename });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label="Income source"
          data-testid="finance-income-mode"
          className="inline-flex rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-0.5"
        >
          {(
            [
              ["folio", "Folio"],
              ["tax_invoice", "Tax Invoice"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              data-testid={`finance-income-mode-${id}`}
              onClick={() => setMode(id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                mode === id ? "bg-[var(--hos-ink)] text-white" : "text-[var(--hos-ink-2)] hover:bg-white/5"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
          {mode === "folio"
            ? "Folio charges and walk-in POS in the period, invoiced or not. Room-charged POS is counted once."
            : "Issued tax invoices (INV) and POS bills. Department chips show that invoice’s share for Rooms, Cafe, Food, Bar, Conference, Laundry, or Spa."}
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Income department"
        data-testid="finance-income-dept"
        className="flex flex-wrap gap-1.5"
      >
        {DEPT_CHIPS.map((chip) => {
          const selected = dept === chip.id;
          const total = chip.id === "all" ? periodRows.reduce((s, r) => s + r.total, 0) : (deptTotals.get(chip.id) ?? 0);
          return (
            <button
              key={chip.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`finance-income-dept-${chip.id}`}
              onClick={() => setDept(chip.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                selected
                  ? "border-[var(--hos-ink)] bg-[var(--hos-ink)] text-white"
                  : "border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-2)] hover:bg-white/5"
              }`}
            >
              {chip.label}
              <span className={`ml-1.5 font-mono font-semibold tabular-nums ${selected ? "text-white/80" : "text-[var(--hos-ink-3)]"}`}>
                {nu(total)}
              </span>
            </button>
          );
        })}
      </div>

      {income.error ? <LoadError message={income.error} onRetry={income.reload} /> : null}

      {summary ? (
        <p className="m-0 text-[12px] font-semibold tabular-nums text-[var(--hos-ink-2)]">
          {summary.count} lines · Net {nu(summary.net)} · SC {nu(summary.sc)} · GST {nu(summary.gst)} · Total {nu(summary.total)}
          {mode === "tax_invoice"
            ? ` · Open ${nu(summary.open)}`
            : ` · Not invoiced ${nu(notInvoicedTotal)}`}
        </p>
      ) : null}

      {mode === "tax_invoice" && summary ? <PaidUnpaidBar paid={summary.paid} unpaid={summary.open} /> : null}

      {mode === "folio" && notInvoiced.length > 0 ? (
        <div
          data-testid="finance-not-invoiced-banner"
          className="rounded-xl border border-[var(--hos-brass)] bg-[rgba(245,158,11,0.08)] px-3 py-2 text-xs text-[var(--hos-ink-2)]"
        >
          {notInvoiced.length} folio line{notInvoiced.length === 1 ? "" : "s"} ({nu(notInvoicedTotal)}) posted but not
          yet on a tax invoice. Switch to Tax Invoice to see only what has been issued.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="hos-search-field min-w-[200px] flex-1">
          <Search className="hos-search-icon" strokeWidth={1.75} aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              }
            }}
            placeholder="Search ref · party · description"
            className="hos-search-input w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] py-2 text-xs"
          />
        </div>
        <Button size="sm" variant="secondary" onClick={exportRows} disabled={rows.length === 0}>
          <Download className="mr-1 size-3.5" /> CSV
        </Button>
      </div>

      {income.loading && !income.data ? (
        <SkeletonRows />
      ) : income.error ? null : rows.length === 0 ? (
        <EmptyState
          title={
            dept === "all"
              ? mode === "folio"
                ? "No folio charges in this period"
                : "No tax invoices issued in this period"
              : `No ${deptLabel} income in this period`
          }
          description="Change the dates, department, or income source."
        />
      ) : (
        <TableShell minWidth={900}>
          <thead>
            <tr className="border-b border-[var(--hos-line)]">
              <th className={TH}>Date</th>
              <th className={TH}>{mode === "folio" ? "Stay" : "Invoice"}</th>
              <th className={TH}>Party</th>
              <th className={TH}>Department</th>
              <th className={TH}>Description</th>
              <th className={`${TH} text-right`}>Net</th>
              <th className={`${TH} text-right`}>GST</th>
              <th className={`${TH} text-right`}>Total</th>
              {mode === "tax_invoice" ? <th className={`${TH} text-right`}>Open</th> : null}
              <th className={TH}>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--hos-line)]">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${TD} font-mono text-[11px]`}>{r.date}</td>
                <td className={`${TD} font-mono font-semibold text-[var(--hos-primary)]`}>{r.ref || "—"}</td>
                <td className={`${TD} font-semibold`}>{r.party || "—"}</td>
                <td className={`${TD} text-[var(--hos-ink-2)]`}>{INCOME_DEPT_LABEL[r.dept]}</td>
                <td className={`${TD} text-[var(--hos-ink-2)]`}>{r.description}</td>
                <td className={`${TD} text-right font-mono tabular-nums`}>{nu(r.net)}</td>
                <td className={`${TD} text-right font-mono tabular-nums`}>{nu(r.gst)}</td>
                <td className={`${TD} text-right font-mono font-semibold tabular-nums`}>{nu(r.total)}</td>
                {mode === "tax_invoice" ? (
                  <td className={`${TD} text-right font-mono tabular-nums`}>{nu(r.open)}</td>
                ) : null}
                <td className={TD}>
                  <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}

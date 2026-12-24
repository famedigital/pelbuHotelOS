import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import type { IncomeMode, IncomeRow } from "@hos-v2/domain";
import { fetchIncome } from "../../lib/finance-books-api";
import { PaidUnpaidBar } from "../PaidUnpaidBar";
import { Kpi, LoadError, SkeletonRows, TableShell, TD, TH, csv, nu, useServerData } from "./finance-ui";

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

export function parseIncomeMode(raw: string | null): IncomeMode {
  return raw === "tax_invoice" ? "tax_invoice" : "folio";
}

export function IncomeTab({ from, to }: { from: string; to: string }) {
  const [params, setParams] = useSearchParams();
  const mode = parseIncomeMode(params.get("mode"));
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

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = income.data?.rows ?? [];
    if (!q) return all;
    return all.filter((r) => `${r.ref} ${r.party} ${r.description}`.toLowerCase().includes(q));
  }, [income.data, query]);

  const summary = income.data?.mode === mode ? income.data.summary : null;
  const notInvoiced = mode === "folio" ? rows.filter((r) => r.status === "not_invoiced") : [];
  const notInvoicedTotal = notInvoiced.reduce((s, r) => s + r.total, 0);

  function exportRows() {
    const res = csv(
      `income-${mode}-${from}_${to}.csv`,
      ["Date", "Ref", "Head", "Party", "Description", "Net", "SC", "GST", "Total", "Paid", "Open", "Status"],
      rows.map((r) => [r.date, r.ref, r.head, r.party, r.description, r.net, r.sc, r.gst, r.total, r.paid, r.open, r.status]),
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
            ? "Every charge posted to folios in the period, invoiced or not."
            : "Issued tax invoices (INV) and POS bills only. Void and superseded excluded."}
        </p>
      </div>

      {income.error ? <LoadError message={income.error} onRetry={income.reload} /> : null}

      {summary ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi label="Lines" value={String(summary.count)} />
          <Kpi label="Net" value={nu(summary.net)} />
          <Kpi label="Service charge" value={nu(summary.sc)} />
          <Kpi label="GST 5%" value={nu(summary.gst)} />
          <Kpi label="Total" value={nu(summary.total)} tone="good" />
          {mode === "tax_invoice" ? (
            <Kpi label="Open" value={nu(summary.open)} tone={summary.open > 0 ? "bad" : undefined} />
          ) : (
            <Kpi label="Not invoiced" value={nu(notInvoicedTotal)} tone={notInvoicedTotal > 0 ? "warn" : undefined} />
          )}
        </div>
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

      {summary && summary.byHead.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {summary.byHead.map((h) => (
            <div key={h.head} className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-1.5 text-xs">
              <span className="text-[var(--hos-ink-3)]">{h.label}</span>{" "}
              <span className="font-mono font-semibold tabular-nums">{nu(h.total)}</span>
            </div>
          ))}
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
      ) : rows.length === 0 ? (
        <EmptyState
          title={mode === "folio" ? "No folio charges in this period" : "No tax invoices issued in this period"}
          description="Change the dates or switch the income source."
        />
      ) : (
        <TableShell minWidth={900}>
          <thead>
            <tr className="border-b border-[var(--hos-line)]">
              <th className={TH}>Date</th>
              <th className={TH}>{mode === "folio" ? "Stay" : "Invoice"}</th>
              <th className={TH}>Party</th>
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

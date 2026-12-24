import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, EmptyState } from "@hos-v2/ui";
import type { HotelBooks, LedgerLine } from "@hos-v2/domain";
import type { DayBookRow } from "../../lib/finance-books-api";
import { Kpi, TableShell, TD, TH, csv, nu } from "./finance-ui";

function LedgerTable({ rows, highlight }: { rows: LedgerLine[]; highlight?: (r: LedgerLine) => boolean }) {
  const dr = rows.reduce((s, r) => s + r.debit, 0);
  const cr = rows.reduce((s, r) => s + r.credit, 0);
  return (
    <TableShell minWidth={560}>
      <thead>
        <tr className="border-b border-[var(--hos-line)]">
          <th className={TH}>Ledger</th>
          <th className={`${TH} text-right`}>Debit</th>
          <th className={`${TH} text-right`}>Credit</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--hos-line)]">
        {rows.map((r) => (
          <tr key={r.id} className={highlight?.(r) ? "bg-[rgba(15,23,42,0.04)] font-bold" : undefined}>
            <td className={TD}>{r.ledger}</td>
            <td className={`${TD} text-right font-mono tabular-nums`}>{r.debit ? nu(r.debit) : "—"}</td>
            <td className={`${TD} text-right font-mono tabular-nums`}>{r.credit ? nu(r.credit) : "—"}</td>
          </tr>
        ))}
        <tr className="border-t-2 border-[var(--hos-line)] font-bold">
          <td className={TD}>Totals</td>
          <td className={`${TD} text-right font-mono tabular-nums`}>{nu(dr)}</td>
          <td className={`${TD} text-right font-mono tabular-nums`}>{nu(cr)}</td>
        </tr>
      </tbody>
    </TableShell>
  );
}

function exportLedger(name: string, books: HotelBooks, rows: LedgerLine[]) {
  const res = csv(
    `${name}-${books.from}_${books.to}.csv`,
    ["Ledger", "Debit", "Credit"],
    rows.map((r) => [r.ledger, r.debit, r.credit]),
  );
  toast.success(`Exported ${res.rows} lines`, { description: res.filename });
}

export function ProfitLossTab({ books }: { books: HotelBooks }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Kpi label="Sales (net of GST)" value={nu(books.salesNet)} />
        <Kpi label="Cost of sales" value={nu(books.cogs)} />
        <Kpi label="Gross profit" value={nu(books.gross)} tone={books.gross >= 0 ? "good" : "bad"} />
        <Kpi label="Operating expenses" value={nu(books.opex)} />
        <Kpi label={books.net >= 0 ? "Net profit" : "Net loss"} value={nu(books.net)} tone={books.net >= 0 ? "good" : "bad"} />
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => exportLedger("profit-loss", books, books.pnlRows)}>
          <Download className="mr-1 size-3.5" /> CSV
        </Button>
      </div>
      <LedgerTable rows={books.pnlRows} highlight={(r) => r.id === "net" || r.id === "cogs"} />
      <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
        Cost of sales = opening stock + stock purchases − closing stock (lot value). Room-charged POS is counted once, on the
        folio.
      </p>
    </div>
  );
}

export function TrialBalanceTab({ books }: { books: HotelBooks }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={books.trialBalanced ? "success" : "danger"}>
          {books.trialBalanced ? "Debits = credits" : "Out of balance"}
        </Badge>
        <Button size="sm" variant="secondary" onClick={() => exportLedger("trial-balance", books, books.trialRows)}>
          <Download className="mr-1 size-3.5" /> CSV
        </Button>
      </div>
      <LedgerTable rows={books.trialRows} />
    </div>
  );
}

export function BalanceSheetTab({ books }: { books: HotelBooks }) {
  const assets = books.balanceRows.filter((r) => r.id.startsWith("a-"));
  const liab = books.balanceRows.filter((r) => r.id.startsWith("l-"));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => exportLedger("balance-sheet", books, books.balanceRows)}>
          <Download className="mr-1 size-3.5" /> CSV
        </Button>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <h4 className="m-0 mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">Assets</h4>
          <LedgerTable rows={assets} highlight={(r) => r.id === "a-tot"} />
        </div>
        <div>
          <h4 className="m-0 mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--hos-ink-3)]">
            Liabilities &amp; equity
          </h4>
          <LedgerTable rows={liab} />
        </div>
      </div>
      <p className="m-0 text-[11px] text-[var(--hos-ink-3)]">
        Cash and bank are movements in the selected period. Receivables are open folio balances today; payables are unpaid
        credit purchase bills less supplier advances.
      </p>
    </div>
  );
}

const DAYBOOK_LABEL: Record<DayBookRow["type"], string> = {
  folio_payment: "Folio payment",
  pos_sale: "POS sale",
  purchase: "Purchase",
  expense: "Expense",
  voucher: "Voucher",
  gst_remit: "GST remit",
};

export function DayBookTab({ rows, from, to }: { rows: DayBookRow[]; from: string; to: string }) {
  const [type, setType] = useState<"all" | DayBookRow["type"]>("all");
  const shown = useMemo(() => (type === "all" ? rows : rows.filter((r) => r.type === type)), [rows, type]);
  const inflow = shown.reduce((s, r) => s + r.inflow, 0);
  const outflow = shown.reduce((s, r) => s + r.outflow, 0);
  const types = [...new Set(rows.map((r) => r.type))];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {(["all", ...types] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                type === t ? "border-[var(--hos-primary)] text-[var(--hos-primary)]" : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
              }`}
            >
              {t === "all" ? "All" : DAYBOOK_LABEL[t]}
            </button>
          ))}
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={shown.length === 0}
          onClick={() => {
            const res = csv(
              `day-book-${from}_${to}.csv`,
              ["Date", "Type", "Ref", "Particulars", "Mode", "In", "Out"],
              shown.map((r) => [r.date, DAYBOOK_LABEL[r.type], r.ref, r.particulars, r.mode, r.inflow, r.outflow]),
            );
            toast.success(`Exported ${res.rows} rows`, { description: res.filename });
          }}
        >
          <Download className="mr-1 size-3.5" /> CSV
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="In" value={nu(inflow)} tone="good" />
        <Kpi label="Out" value={nu(outflow)} tone="bad" />
        <Kpi label="Net" value={nu(inflow - outflow)} />
      </div>
      {shown.length === 0 ? (
        <EmptyState title="Nothing in the day book" description="No payments, sales, purchases or vouchers in this period." />
      ) : (
        <TableShell minWidth={820}>
          <thead>
            <tr className="border-b border-[var(--hos-line)]">
              <th className={TH}>Date</th>
              <th className={TH}>Type</th>
              <th className={TH}>Ref</th>
              <th className={TH}>Particulars</th>
              <th className={TH}>Mode</th>
              <th className={`${TH} text-right`}>In</th>
              <th className={`${TH} text-right`}>Out</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--hos-line)]">
            {shown.map((r) => (
              <tr key={`${r.type}-${r.id}`}>
                <td className={`${TD} font-mono text-[11px]`}>{r.date}</td>
                <td className={TD}>
                  <Badge tone="muted">{DAYBOOK_LABEL[r.type]}</Badge>
                </td>
                <td className={`${TD} font-mono`}>{r.ref || "—"}</td>
                <td className={TD}>{r.particulars}</td>
                <td className={`${TD} text-[var(--hos-ink-3)]`}>{r.mode}</td>
                <td className={`${TD} text-right font-mono tabular-nums text-[var(--hos-emerald)]`}>
                  {r.inflow ? nu(r.inflow) : ""}
                </td>
                <td className={`${TD} text-right font-mono tabular-nums text-[var(--hos-ruby)]`}>
                  {r.outflow ? nu(r.outflow) : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}

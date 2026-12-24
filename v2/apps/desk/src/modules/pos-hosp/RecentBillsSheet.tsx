import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { formatNu } from "../../lib/front-office-store";
import { runCommandRaw, sessionPropertyId } from "../../lib/api";
import { printGuestCheck } from "../../lib/pos-thermal-print";
import { useSettingsStore } from "../../lib/settings-store";
import { inferPosPaperDept } from "../../lib/bill-sections";
import { formatPaperDocNo, ledgerSerialLine, PAPER_DEPT_LABEL } from "../../lib/paper-numbers";
import { hotelLetterheadFromStore } from "../../lib/hotel-letterhead";

export type RecentPosBill = {
  id: string;
  status: string;
  sale_path?: string | null;
  table_label?: string | null;
  invoice_no?: string | null;
  business_date?: string | null;
  total_amount?: string | number | null;
  settled_at?: string | null;
  created_at?: string | null;
  line_count?: number | null;
  tenders?: string | null;
};

type SaleDetail = {
  id: string;
  status: string;
  invoiceNo: string | null;
  tableLabel: string | null;
  net: number;
  sc: number;
  gst: number;
  total: number;
  lines: Array<{ name: string; qty: number; netUnit: number; station?: string | null; category?: string | null }>;
  businessDate?: string | null;
  payments: Array<{ tender: string; amount: number }>;
};

type Props = {
  open: boolean;
  onClose: () => void;
};

export async function reprintPosBill(orderId: string): Promise<void> {
  const propertyId = sessionPropertyId();
  if (!propertyId) {
    toast.error("No active property selected.");
    return;
  }
  const res = await runCommandRaw<{ order: SaleDetail }>("pos.sales.get", { propertyId, orderId });
  if (!res.ok) {
    toast.error("Could not load bill", { description: res.error });
    return;
  }
  const bill = res.data.order;
  const tender = bill.payments.map((p) => `${p.tender} ${Math.round(p.amount)}`).join(" + ");
  const dept = inferPosPaperDept(bill.lines, bill.tableLabel);
  const letterhead = hotelLetterheadFromStore();
  printGuestCheck({
    propertyName: letterhead.hotelName,
    title: bill.invoiceNo ? "TAX INVOICE" : "BILL",
    billNo: bill.invoiceNo,
    paperNo: formatPaperDocNo({
      dept,
      storedDocNo: bill.invoiceNo,
      year: Number((bill.businessDate ?? "").slice(0, 4)) || undefined,
    }),
    deptTitle: `${PAPER_DEPT_LABEL[dept]} bill`,
    ledgerNo: ledgerSerialLine(bill.invoiceNo),
    tableLabel: bill.tableLabel || "Counter",
    lines: bill.lines.map((l) => ({ name: l.name, qty: l.qty, netUnit: l.netUnit, station: l.station, category: l.category })),
    net: bill.net,
    sc: bill.sc,
    bst: bill.gst,
    total: bill.total,
    tender: tender || null,
    paid: bill.total,
    changeGiven: null,
    statusLabel: "SETTLED",
    tpn: letterhead.tpn,
    gstTpn: letterhead.gstTpn,
    address: letterhead.address,
    phone: letterhead.contact,
    bankAccount: letterhead.bankAccount,
    accountLabel: letterhead.accountLabel,
    email: letterhead.email,
  });
}

export function RecentBillsSheet({ open, onClose }: Props) {
  const [rows, setRows] = useState<RecentPosBill[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = (q: string) => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      setRows([]);
      setError("No active property selected.");
      return;
    }
    setLoading(true);
    setError(null);
    void runCommandRaw<{ orders: RecentPosBill[] }>("pos.recent.list", {
      propertyId,
      query: q.trim() || undefined,
      limit: 100,
    })
      .then((res) => {
        if (!res.ok) throw new Error(res.error);
        setRows(res.data.orders ?? []);
        setSelected(0);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[pos] recent bills failed", err);
        setError(msg);
        setRows([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!open) return;
    setQuery("");
    load("");
    queueMicrotask(() => inputRef.current?.focus());
  }, [open]);

  const filtered = useMemo(() => rows, [rows]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelected((i) => Math.min(filtered.length - 1, i + 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelected((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === "F10") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "p" || e.key === "P") {
        const bill = filtered[selected];
        if (!bill || busy) return;
        e.preventDefault();
        setBusy(true);
        void reprintPosBill(bill.id).finally(() => setBusy(false));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, filtered, selected, busy, onClose]);

  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-40 flex items-end justify-center bg-black/35 p-3 md:items-center"
      data-testid="pos-recent-sheet"
      role="dialog"
      aria-label="Recent bills"
    >
      <div className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hos-line)] px-3 py-2">
          <p className="m-0 text-sm font-semibold text-[var(--hos-ink)]">Recent bills · PgUp</p>
          <button type="button" className="text-xs font-semibold" onClick={onClose}>
            Esc
          </button>
        </div>
        <div className="px-3 py-2">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                load(query);
              }
              if (e.key === "Escape") {
                e.preventDefault();
                if (query) setQuery("");
                else onClose();
              }
            }}
            placeholder="Search invoice or table"
            aria-label="Search recent bills"
            className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
          />
        </div>
        {error ? <p className="px-3 text-xs text-[var(--hos-ruby)]">{error}</p> : null}
        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <p className="p-4 text-xs text-[var(--hos-ink-3)]">Loading recent bills…</p>
          ) : filtered.length === 0 ? (
            <p className="p-4 text-xs text-[var(--hos-ink-3)]">No settled bills yet. Settle a check, then press PgUp.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--hos-cell)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Vch No</th>
                  <th className="px-3 py-2">Particulars</th>
                  <th className="px-3 py-2 text-right">Amount Nu</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, i) => (
                  <tr
                    key={r.id}
                    data-recent-selected={i === selected ? "true" : undefined}
                    className={`cursor-pointer border-t border-[var(--hos-line)] ${
                      i === selected ? "bg-[var(--hos-bg-2)]" : "bg-[var(--hos-cell)]"
                    }`}
                    onClick={() => setSelected(i)}
                    onDoubleClick={() => {
                      setBusy(true);
                      void reprintPosBill(r.id).finally(() => setBusy(false));
                    }}
                  >
                    <td className="px-3 py-2 font-mono">
                      {r.business_date ? String(r.business_date).slice(0, 10) : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold">{r.invoice_no ?? `#${r.id.slice(0, 8)}`}</td>
                    <td className="px-3 py-2">
                      {r.table_label || "Counter"} · {r.line_count ?? 0} ln
                      {r.tenders ? ` · ${r.tenders}` : ""}
                      {r.status === "void" ? " · VOID" : ""}
                    </td>
                    <td className="hos-num px-3 py-2 text-right font-semibold">
                      {formatNu(Number(r.total_amount ?? 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-[var(--hos-line)] px-3 py-2">
          <p className="m-0 text-[10px] text-[var(--hos-ink-3)]">↑↓ select · P reprint · Esc close</p>
          <button
            type="button"
            data-testid="pos-recent-reprint"
            disabled={!filtered[selected] || busy}
            className="rounded-lg bg-[var(--hos-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            onClick={() => {
              const bill = filtered[selected];
              if (!bill) return;
              setBusy(true);
              void reprintPosBill(bill.id).finally(() => setBusy(false));
            }}
          >
            {busy ? "Printing…" : "Reprint"}
          </button>
        </div>
      </div>
    </div>
  );
}

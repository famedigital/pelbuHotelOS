import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge, Button, EmptyState, GlassPanel, KpiCard, ModuleFrame } from "@hos-v2/ui";
import { Download, RefreshCw } from "lucide-react";
import { runCommandRaw, sessionPropertyId } from "../lib/api";
import { fetchAllPages } from "../lib/paged-select";
import { formatNu } from "../lib/front-office-store";
import { useFrontOfficeStore } from "../lib/front-office-store";

type PosOrderDbRow = {
  id: string;
  status: string;
  sale_path?: string | null;
  table_label?: string | null;
  covers?: number | null;
  invoice_no?: string | null;
  business_date?: string | null;
  net_amount?: string | number | null;
  sc_amount?: string | number | null;
  gst_amount?: string | number | null;
  total_amount?: string | number | null;
  settled_at?: string | null;
  created_at?: string | null;
};

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Persisted POS Sales Register (`/sales`) backed by `pos.sales.list` (`v2.pos_orders`).
 * Dense opaque table rows following Alpine Glass office-grids rules.
 */
export function SalesPage() {
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const [from, setFrom] = useState(() => businessDate || new Date().toISOString().slice(0, 10));
  const [to, setTo] = useState(() => businessDate || new Date().toISOString().slice(0, 10));
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<PosOrderDbRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = useCallback(() => {
    const propertyId = sessionPropertyId();
    if (!propertyId) {
      setRows([]);
      setError("No active property selected.");
      return;
    }
    start(async () => {
      setError(null);
      try {
        const orders = await fetchAllPages<PosOrderDbRow>(async (offset, limit) => {
          const res = await runCommandRaw<{ orders: PosOrderDbRow[] }>("pos.sales.list", {
            propertyId,
            from: from || undefined,
            to: to || undefined,
            limit,
            offset,
          });
          if (!res.ok) throw new Error(res.error);
          return res.data.orders ?? [];
        });
        setRows(orders);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        setRows([]);
        toast.error("Could not load POS sales", { description: msg });
      }
    });
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.invoice_no ?? "").toLowerCase().includes(q) ||
        (r.table_label ?? "").toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q),
    );
  }, [rows, query]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => {
        if (r.status === "void") return acc;
        acc.count += 1;
        acc.net += Number(r.net_amount ?? 0);
        acc.tax += Number(r.sc_amount ?? 0) + Number(r.gst_amount ?? 0);
        acc.gross += Number(r.total_amount ?? 0);
        return acc;
      },
      { count: 0, net: 0, tax: 0, gross: 0 },
    );
  }, [filtered]);

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.info("No rows to export");
      return;
    }
    const header = [
      "invoice_no",
      "business_date",
      "table_label",
      "sale_path",
      "status",
      "net_btn",
      "sc_btn",
      "gst_btn",
      "total_btn",
      "settled_at",
    ];
    const lines = [
      header.join(","),
      ...filtered.map((r) =>
        [
          r.invoice_no ?? "",
          r.business_date ?? "",
          r.table_label ?? "",
          r.sale_path ?? "counter",
          r.status,
          Number(r.net_amount ?? 0).toFixed(2),
          Number(r.sc_amount ?? 0).toFixed(2),
          Number(r.gst_amount ?? 0).toFixed(2),
          Number(r.total_amount ?? 0).toFixed(2),
          r.settled_at ?? "",
        ]
          .map(csvEscape)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pos-sales-${from || "all"}-to-${to || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported POS sales CSV", { description: `${filtered.length} rows` });
  };

  return (
    <ModuleFrame
      title="POS Sales Register"
      description="Persisted bills from v2.pos_orders · filter by business date · CSV export"
      actions={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download className="mr-1 size-3.5" aria-hidden />
            Export CSV
          </Button>
          <Button size="sm" onClick={load} disabled={pending}>
            <RefreshCw className={`mr-1 size-3.5 ${pending ? "animate-spin" : ""}`} aria-hidden />
            Refresh
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard label="Bills" value={totals.count} delta={`${filtered.length} shown`} />
          <KpiCard label="Net" value={formatNu(totals.net)} delta="Excl. SC/GST" />
          <KpiCard label="SC + GST" value={formatNu(totals.tax)} delta="Tax & service" />
          <KpiCard label="Gross" value={formatNu(totals.gross)} delta="Total sales" />
        </div>

        <GlassPanel className="flex flex-wrap items-end gap-3 p-3">
          <label className="flex flex-col gap-1 text-[11px] text-[var(--hos-ink-3)]">
            From
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--hos-ink-3)]">
            To
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs text-[var(--hos-ink)]"
            />
          </label>
          <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-[11px] text-[var(--hos-ink-3)]">
            Search invoice / table / status
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="INV-POS-2026-0001 or T4"
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2.5 py-1.5 text-xs text-[var(--hos-ink)]"
            />
          </label>
        </GlassPanel>

        {error ? (
          <GlassPanel className="p-3 text-xs text-[var(--hos-danger)]">{error}</GlassPanel>
        ) : null}

        <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
          {filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title={pending ? "Loading sales..." : "No POS bills in range"}
                description="Settle a check at the POS counter or widen the business date filter."
              />
            </div>
          ) : (
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--hos-line)] bg-[var(--hos-cell)] text-[10px] uppercase text-[var(--hos-ink-3)]">
                <tr>
                  <th className="px-3 py-2">Invoice / Ref</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Table / Path</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Net</th>
                  <th className="px-3 py-2 text-right">SC + GST</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hos-line)]">
                {filtered.map((r) => (
                  <tr key={r.id} className="bg-[var(--hos-cell)] hover:bg-[var(--hos-bg-2)]">
                    <td className="px-3 py-2 font-mono font-semibold text-[var(--hos-ink)]">
                      {r.invoice_no ?? `#${r.id.slice(0, 8)}`}
                    </td>
                    <td className="px-3 py-2 text-[var(--hos-ink-2)]">
                      {r.business_date ? String(r.business_date).slice(0, 10) : "—"}
                    </td>
                    <td className="px-3 py-2 text-[var(--hos-ink)]">
                      {r.table_label || "Counter"}{" "}
                      <span className="text-[10px] text-[var(--hos-ink-3)]">({r.sale_path || "counter"})</span>
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          r.status === "settled"
                            ? "success"
                            : r.status === "void"
                              ? "danger"
                              : "default"
                        }
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="hos-num px-3 py-2 text-right">{formatNu(Number(r.net_amount ?? 0))}</td>
                    <td className="hos-num px-3 py-2 text-right text-[var(--hos-ink-2)]">
                      {formatNu(Number(r.sc_amount ?? 0) + Number(r.gst_amount ?? 0))}
                    </td>
                    <td className="hos-num px-3 py-2 text-right font-semibold text-[var(--hos-ink)]">
                      {formatNu(Number(r.total_amount ?? 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </ModuleFrame>
  );
}

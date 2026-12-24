import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Button,
  DeskSidebar,
  EmptyState,
  SheetContextMenu,
  SheetFrame,
  SheetGrid,
  SheetMoreMenu,
  SheetRibbon,
  copySheetText,
  useSheetContextMenu,
} from "@hos-v2/ui";
import { formatNu } from "../lib/front-office-store";
import { fetchProcurementBill, fetchProcurementBills, voidProcurementBill, type ProcurementBillDetail, type ProcurementBillRow } from "../lib/procurement-remote";
import { exportCsv } from "../lib/finance-reports";
import { PurchaseBillEntrySidebar } from "./PurchaseBillEntryPage";

function monthBounds(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const last = new Date(y, now.getMonth() + 1, 0).getDate();
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${String(last).padStart(2, "0")}` };
}

export function PurchasesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const entryOpen = location.pathname.replace(/\/$/, "") === "/purchases/new";
  const bounds = monthBounds();
  const [from, setFrom] = useState(bounds.from);
  const [to, setTo] = useState(bounds.to);
  const [supplier, setSupplier] = useState("");
  const [ref, setRef] = useState("");
  const [mode, setMode] = useState("all");
  const [bills, setBills] = useState<ProcurementBillRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<ProcurementBillDetail | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidOpen, setVoidOpen] = useState(false);
  const sheetMenu = useSheetContextMenu();

  const load = () => {
    setLoading(true);
    setError(null);
    void fetchProcurementBills(from, to)
      .then((rows) => setBills(rows))
      .catch((err: unknown) => {
        const raw = err instanceof Error ? err.message : "Could not load purchase bills";
        let msg = raw;
        try {
          const parsed = JSON.parse(raw) as { error?: unknown };
          if (typeof parsed.error === "string" && parsed.error.trim()) {
            msg =
              parsed.error === "DATABASE_REQUIRED"
                ? "Purchase bills need the hotel database"
                : parsed.error;
          }
        } catch (parseErr) {
          console.error("[purchases] error parse failed", parseErr);
        }
        console.error("[purchases] load failed", err);
        setError(msg);
        setBills([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);


  const rows = useMemo(() => {
    const s = supplier.trim().toLowerCase();
    const r = ref.trim().toLowerCase();
    return bills.filter((b) => {
      if (s && !b.supplierName.toLowerCase().includes(s)) return false;
      if (r && !`${b.billNo} ${b.journalNo ?? ""}`.toLowerCase().includes(r)) return false;
      if (mode !== "all" && b.paymentMode !== mode) return false;
      return true;
    });
  }, [bills, supplier, ref, mode]);

  const total = rows.reduce((sum, b) => sum + b.grandTotalBtn, 0);

  const closeBill = () => {
    setOpen(null);
    setVoidOpen(false);
    setVoidReason("");
  };

  const openBill = (id: string) => {
    if (entryOpen) navigate("/purchases");
    void fetchProcurementBill(id)
      .then((bill) => {
        setOpen(bill);
        setVoidOpen(false);
        setVoidReason("");
      })
      .catch((err: unknown) => {
        console.error("[purchases] bill open failed", err);
        toast.error(err instanceof Error ? err.message : "Could not open bill");
      });
  };

  const exportRows = () => {
    const res = exportCsv(
      `purchases-${from}_${to}.csv`,
      ["Date", "Supplier", "Bill", "Mode", "Lines", "Total"],
      rows.map((b) => [b.billDate, b.supplierName, b.billNo, b.paymentMode, String(b.lineCount), String(b.grandTotalBtn)]),
    );
    toast.success(`Exported ${res.rows} bills`);
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Purchases"
        find={
          <>
            <input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} />
            <input
              aria-label="Supplier"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setSupplier("")}
              placeholder="Supplier"
              className="min-w-[140px] flex-1"
            />
            <input
              aria-label="Bill ref"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setRef("")}
              placeholder="Bill ref"
            />
            <select aria-label="Payment terms" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="all">All terms</option>
              <option value="cash">Cash</option>
              <option value="credit">Credit AP</option>
              <option value="bank">Bank</option>
              <option value="card">Card</option>
            </select>
          </>
        }
        totals={`${rows.length} bills · ${formatNu(total)}`}
        more={
          <SheetMoreMenu
            items={[
              { id: "cfm", label: "CFM & suppliers", onSelect: () => navigate("/purchases/ops") },
              { id: "excel", label: "Export Excel", onSelect: exportRows, disabled: rows.length === 0 },
              { id: "print", label: "Print", onSelect: () => window.print() },
            ]}
          />
        }
        primary={
          <Button
            size="sm"
            onClick={() => {
              closeBill();
              navigate("/purchases/new");
            }}
            data-testid="purchase-new-bill"
          >
            <Plus className="mr-1 size-3.5" /> New bill
          </Button>
        }
      />
      {error ? (
        <div className="rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-xs text-[var(--hos-ruby)]">
          {error}{" "}
          <button type="button" className="font-bold underline" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}
      <SheetGrid>
        <div className="flex min-h-0 flex-1 gap-2">
          <div className="hos-sheet-scroll relative min-h-0 min-w-0 flex-1">
            {loading ? (
              <p className="p-4 text-xs text-[var(--hos-ink-3)]">Loading purchase bills…</p>
            ) : rows.length === 0 ? (
              <EmptyState
                title="No purchase bills in this period"
                description="Post a supplier bill to fill the register."
                action={
                  <Button
                    size="sm"
                    onClick={() => {
                      closeBill();
                      navigate("/purchases/new");
                    }}
                  >
                    New bill
                  </Button>
                }
              />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Supplier</th>
                    <th>Bill</th>
                    <th>Terms</th>
                    <th className="text-right">Lines</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr
                      key={b.id}
                      className="hos-sheet-row"
                      data-clickable="true"
                      onClick={() => openBill(b.id)}
                      onContextMenu={(e) =>
                        sheetMenu.openAt(e, [
                          { id: "open", label: "Open bill", onSelect: () => openBill(b.id) },
                          {
                            id: "copy",
                            label: "Copy bill ref",
                            onSelect: () => {
                              void copySheetText(b.billNo).then((ok) => {
                                if (ok) toast.success("Bill ref copied");
                                else toast.error("Could not copy bill ref");
                              });
                            },
                          },
                        ])
                      }
                    >
                      <td className="font-mono">{b.billDate}</td>
                      <td className="font-semibold">{b.supplierName}</td>
                      <td className="font-mono">{b.billNo}</td>
                      <td className="capitalize">{b.paymentMode === "credit" ? "AP (Credit)" : b.paymentMode}</td>
                      <td className="text-right tabular-nums">{b.lineCount}</td>
                      <td className="text-right font-mono font-semibold tabular-nums">{formatNu(b.grandTotalBtn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {entryOpen ? (
            <PurchaseBillEntrySidebar
              onClose={() => navigate("/purchases")}
              onSaved={() => {
                load();
                navigate("/purchases");
              }}
            />
          ) : open ? (
            <DeskSidebar
              open
              kicker="Purchase 360"
              title={open.billNo}
              subtitle={`${open.supplierName} · ${open.billDate} · ${open.paymentMode} · ${formatNu(open.grandTotalBtn)}`}
              onClose={() => {
                if (voidOpen) {
                  setVoidOpen(false);
                  return;
                }
                closeBill();
              }}
              testId="purchase-bill-sidebar"
              footer={
                voidOpen ? (
                  <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3">
                    <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                      Void reason
                      <input
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
                      />
                    </label>
                    <div className="mt-2 flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setVoidOpen(false)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        disabled={voidReason.trim().length < 3}
                        onClick={() => {
                          void voidProcurementBill(open.id, voidReason.trim()).then((res) => {
                            if (!res.ok) {
                              toast.error(res.error);
                              return;
                            }
                            toast.success("Bill voided");
                            closeBill();
                            load();
                          });
                        }}
                      >
                        Confirm void
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button size="sm" variant="secondary" className="w-full" onClick={() => setVoidOpen(true)}>
                    Void bill
                  </Button>
                )
              }
            >
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase text-[var(--hos-ink-3)]">
                      <th className="py-1">Item</th>
                      <th className="py-1 text-right">Qty</th>
                      <th className="py-1">Unit</th>
                      <th className="py-1 text-right">Cost</th>
                      <th className="py-1 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {open.lines.map((l) => (
                      <tr key={l.id} className="border-t border-[var(--hos-line)]">
                        <td className="py-1 pr-1">{l.itemName}</td>
                        <td className="py-1 text-right tabular-nums">{l.qty}</td>
                        <td className="py-1">{l.unit}</td>
                        <td className="py-1 text-right font-mono">{formatNu(l.unitCostBtn)}</td>
                        <td className="py-1 text-right font-mono">{formatNu(l.lineTotalBtn)}</td>
                      </tr>
                    ))}
                    {open.lines.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-3 text-[var(--hos-ink-3)]">Quick bill · no stock lines</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
            </DeskSidebar>
          ) : null}
        </div>
      </SheetGrid>
      <SheetContextMenu
        open={Boolean(sheetMenu.menu)}
        x={sheetMenu.menu?.x ?? 0}
        y={sheetMenu.menu?.y ?? 0}
        items={sheetMenu.menu?.items ?? []}
        onClose={sheetMenu.close}
      />
    </SheetFrame>
  );
}

import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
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
import {
  fetchProcurementBill,
  fetchProcurementBills,
  voidProcurementBill,
  type ProcurementBillDetail,
  type ProcurementBillRow,
} from "../lib/procurement-remote";
import { exportCsv } from "../lib/finance-reports";
import {
  boundsForHorizon,
  minNumMatch,
  textMatch,
  thimphuDay,
  type RegisterHorizon,
} from "../lib/register-range";

type SortKey = "billDate" | "supplierName" | "billNo" | "lineCount" | "grandTotalBtn";

const HORIZONS: Array<{ id: Exclude<RegisterHorizon, "custom">; label: string }> = [
  { id: "today", label: "Today" },
  { id: "week", label: "7D" },
  { id: "month", label: "Month" },
  { id: "all", label: "All" },
];

function termsLabel(mode: string): string {
  if (mode === "credit") return "AP (Credit)";
  if (mode === "cash") return "Cash";
  if (mode === "bank") return "Bank";
  if (mode === "card") return "Card";
  return mode;
}

export function PurchasesPage() {
  const navigate = useNavigate();
  const today = thimphuDay();
  const month = boundsForHorizon("month", today);
  const [horizon, setHorizon] = useState<RegisterHorizon>("month");
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [query, setQuery] = useState("");
  const [colWhen, setColWhen] = useState("");
  const [colSupplier, setColSupplier] = useState("");
  const [colRef, setColRef] = useState("");
  const [colMode, setColMode] = useState("all");
  const [colLinesMin, setColLinesMin] = useState("");
  const [colTotalMin, setColTotalMin] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("billDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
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
    void fetchProcurementBills(from || undefined, to || undefined)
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

  const applyHorizon = (next: Exclude<RegisterHorizon, "custom">) => {
    const b = boundsForHorizon(next, today);
    setHorizon(next);
    setFrom(b.from);
    setTo(b.to);
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = bills.filter((b) => {
      if (q && !`${b.supplierName} ${b.billNo} ${b.journalNo ?? ""}`.toLowerCase().includes(q)) return false;
      if (!textMatch(b.billDate, colWhen)) return false;
      if (!textMatch(b.supplierName, colSupplier)) return false;
      if (!textMatch(`${b.billNo} ${b.journalNo ?? ""}`, colRef)) return false;
      if (colMode !== "all" && b.paymentMode !== colMode) return false;
      if (!minNumMatch(b.lineCount, colLinesMin)) return false;
      if (!minNumMatch(b.grandTotalBtn, colTotalMin)) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [bills, query, colWhen, colSupplier, colRef, colMode, colLinesMin, colTotalMin, sortKey, sortDir]);

  const total = rows.reduce((sum, b) => sum + b.grandTotalBtn, 0);
  const creditOpen = rows
    .filter((b) => b.paymentMode === "credit")
    .reduce((sum, b) => sum + b.grandTotalBtn, 0);

  const closeBill = () => {
    setOpen(null);
    setVoidOpen(false);
    setVoidReason("");
  };

  const openBill = (id: string) => {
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

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "billDate" || key === "grandTotalBtn" ? "desc" : "asc");
    }
  };

  const exportRows = () => {
    const res = exportCsv(
      `purchases-${from || "all"}_${to || "all"}.csv`,
      ["Date", "Supplier", "Bill", "Mode", "Lines", "Total"],
      rows.map((b) => [b.billDate, b.supplierName, b.billNo, b.paymentMode, String(b.lineCount), String(b.grandTotalBtn)]),
    );
    toast.success(`Exported ${res.rows} bills`);
  };

  const goNew = () => {
    closeBill();
    navigate("/purchases/new");
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="Purchase bills"
        find={
          <>
            {HORIZONS.map((h) => (
              <button
                key={h.id}
                type="button"
                className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold"
                data-active={horizon === h.id ? "true" : "false"}
                style={
                  horizon === h.id
                    ? { background: "var(--hos-primary)", color: "var(--hos-on-primary, #fff)" }
                    : undefined
                }
                onClick={() => applyHorizon(h.id)}
              >
                {h.label}
              </button>
            ))}
            <input
              type="date"
              aria-label="From"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setHorizon("custom");
              }}
            />
            <input
              type="date"
              aria-label="To"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setHorizon("custom");
              }}
            />
            <input
              aria-label="Search purchases"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Supplier or bill ref"
              className="min-w-[140px] flex-1"
            />
          </>
        }
        totals={`${rows.length} bills · ${formatNu(total)} · AP ${formatNu(creditOpen)}`}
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
          <Button size="sm" onClick={goNew} data-testid="purchase-new-bill">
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
                  <Button size="sm" onClick={goNew}>
                    New bill
                  </Button>
                }
              />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>
                      <button type="button" className="font-bold" onClick={() => toggleSort("billDate")}>
                        When landed
                      </button>
                      <input
                        aria-label="Filter date"
                        value={colWhen}
                        onChange={(e) => setColWhen(e.target.value)}
                        onKeyDown={(e) => e.key === "Escape" && setColWhen("")}
                        placeholder="Date…"
                        className="mt-1 w-full"
                      />
                    </th>
                    <th>
                      <button type="button" className="font-bold" onClick={() => toggleSort("supplierName")}>
                        Supplier name
                      </button>
                      <input
                        aria-label="Filter supplier"
                        value={colSupplier}
                        onChange={(e) => setColSupplier(e.target.value)}
                        onKeyDown={(e) => e.key === "Escape" && setColSupplier("")}
                        placeholder="Supplier…"
                        className="mt-1 w-full"
                      />
                    </th>
                    <th>
                      <button type="button" className="font-bold" onClick={() => toggleSort("billNo")}>
                        Bill ref #
                      </button>
                      <input
                        aria-label="Filter bill ref"
                        value={colRef}
                        onChange={(e) => setColRef(e.target.value)}
                        onKeyDown={(e) => e.key === "Escape" && setColRef("")}
                        placeholder="Ref…"
                        className="mt-1 w-full"
                      />
                    </th>
                    <th>
                      Payment terms
                      <select
                        aria-label="Filter payment terms"
                        value={colMode}
                        onChange={(e) => setColMode(e.target.value)}
                        className="mt-1 w-full"
                      >
                        <option value="all">All</option>
                        <option value="cash">Cash</option>
                        <option value="credit">Credit AP</option>
                        <option value="bank">Bank</option>
                        <option value="card">Card</option>
                      </select>
                    </th>
                    <th className="text-right">
                      <button type="button" className="font-bold" onClick={() => toggleSort("lineCount")}>
                        Lines
                      </button>
                      <input
                        aria-label="Min lines"
                        value={colLinesMin}
                        onChange={(e) => setColLinesMin(e.target.value.replace(/[^\d.]/g, ""))}
                        onKeyDown={(e) => e.key === "Escape" && setColLinesMin("")}
                        placeholder="Min"
                        className="mt-1 w-full text-right"
                      />
                    </th>
                    <th className="text-right">
                      <button type="button" className="font-bold" onClick={() => toggleSort("grandTotalBtn")}>
                        Total Nu
                      </button>
                      <input
                        aria-label="Min total"
                        value={colTotalMin}
                        onChange={(e) => setColTotalMin(e.target.value.replace(/[^\d.]/g, ""))}
                        onKeyDown={(e) => e.key === "Escape" && setColTotalMin("")}
                        placeholder="Min Nu"
                        className="mt-1 w-full text-right"
                      />
                    </th>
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
                      <td>{termsLabel(b.paymentMode)}</td>
                      <td className="text-right tabular-nums">{b.lineCount}</td>
                      <td className="text-right font-mono font-semibold tabular-nums">{formatNu(b.grandTotalBtn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {open ? (
            <DeskSidebar
              open
              kicker="Purchase 360"
              title={open.billNo}
              subtitle={`${open.supplierName} · ${open.billDate} · ${termsLabel(open.paymentMode)} · ${formatNu(open.grandTotalBtn)}`}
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
              <p className="m-0 mb-2 text-[11px] text-[var(--hos-ink-3)]">
                Taxable {formatNu(open.taxableBtn)} · GST {formatNu(open.gstBtn)} · {open.category}
                {open.journalNo ? ` · Jrnl ${open.journalNo}` : ""}
              </p>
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
                      <td colSpan={5} className="py-3 text-[var(--hos-ink-3)]">
                        Quick bill · no stock lines
                      </td>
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

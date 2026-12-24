import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button, EmptyState, SheetFrame, SheetGrid, SheetRibbon } from "@hos-v2/ui";
import { formatNu } from "../lib/front-office-store";
import { PURCHASE_CATEGORIES, purchaseUomToReceiveUnit, type PurchaseCategoryId } from "../lib/fiscal-store";
import { useInventoryStore } from "../lib/inventory-store";
import { hydrateInventoryFromApi } from "../lib/inventory-remote";
import { ensureSupplierRemote, listSuppliersRemote } from "../lib/party-ledger-remote";
import {
  fetchProcurementAdvances,
  newIdempotencyKey,
  postProcurementBill,
  type ProcurementAdvanceRow,
} from "../lib/procurement-remote";
import { sessionPropertyId } from "../lib/api";
import { rawAmount } from "../lib/finance-books-api";
import { thimphuDay } from "../lib/register-range";

type Line = {
  key: string;
  skuId: string;
  itemName: string;
  qty: string;
  unit: string;
  cost: string;
};

const UNITS = ["ea", "bottle", "carton", "ml"] as const;

function blankLine(): Line {
  return { key: crypto.randomUUID(), skuId: "", itemName: "", qty: "1", unit: "ea", cost: "" };
}

function defaultUnit(barKind?: string): string {
  if (barKind === "spirit") return "bottle";
  if (barKind === "beer") return "carton";
  return "ea";
}

export function PurchaseBillEntryPage() {
  const navigate = useNavigate();
  const skus = useInventoryStore((s) => s.skus);
  const [advances, setAdvances] = useState<ProcurementAdvanceRow[]>([]);
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState(thimphuDay);
  const [supplierName, setSupplierName] = useState("");
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [category, setCategory] = useState<PurchaseCategoryId>("grocery");
  const [mode, setMode] = useState<"cash" | "bank" | "card" | "credit">("credit");
  const [journalNo, setJournalNo] = useState("");
  const [advanceId, setAdvanceId] = useState("");
  const [gstOn, setGstOn] = useState(true);
  const [lines, setLines] = useState<Line[]>(() => [blankLine(), blankLine(), blankLine(), blankLine(), blankLine()]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const idem = useRef(newIdempotencyKey());

  useEffect(() => {
    void hydrateInventoryFromApi();
    void listSuppliersRemote().then((res) => {
      if (res.ok) setSuppliers(res.data.suppliers.map((s) => ({ id: s.id, name: s.name })));
      else {
        setLoadError(res.error);
        toast.error(res.error);
      }
    });
    void fetchProcurementAdvances(sessionPropertyId())
      .then(setAdvances)
      .catch((err: unknown) => {
        console.error("[purchases] advances load failed", err);
        toast.error(err instanceof Error ? err.message : "Could not load CFM advances");
        setAdvances([]);
      });
  }, []);

  const openAdvances = advances.filter((a) => a.status === "open");
  const lineTotal = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const qty = Number(line.qty) || 0;
        const cost = Number(line.cost) || 0;
        return sum + qty * cost;
      }, 0),
    [lines],
  );
  const taxable = Math.round(lineTotal * 100) / 100;
  const gst =
    gstOn && category !== "veg_dairy" && category !== "utilities" && category !== "payroll"
      ? Math.round(taxable * 0.05 * 100) / 100
      : 0;
  const grand = Math.round((taxable + gst) * 100) / 100;

  const patchLine = (key: string, patch: Partial<Line>) => {
    setLines((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const pickSku = (key: string, skuId: string) => {
    const sku = skus.find((s) => s.id === skuId);
    setLines((rows) =>
      rows.map((r) =>
        r.key === key
          ? {
              ...r,
              skuId,
              itemName: sku?.name || r.itemName,
              unit: sku ? defaultUnit(sku.barKind) : r.unit,
            }
          : r,
      ),
    );
  };

  const save = async () => {
    if (!billNo.trim() || !supplierName.trim()) {
      toast.error("Bill ref and supplier are required");
      return;
    }
    if (!(grand > 0)) {
      toast.error("Add at least one line with a cost");
      return;
    }
    if (mode === "cash" && !advanceId) {
      toast.error("Cash bill needs an open CFM advance");
      return;
    }
    if (mode === "bank" && !journalNo.trim()) {
      toast.error("Bank bill needs a journal / cheque no.");
      return;
    }
    setSaving(true);
    try {
      const supplier = await ensureSupplierRemote(supplierName);
      if (!supplier.ok) {
        toast.error(supplier.error);
        return;
      }
      const postedLines = lines
        .filter((l) => l.itemName.trim() && Number(l.qty) > 0)
        .map((l) => ({
          itemName: l.itemName.trim(),
          qty: Number(l.qty),
          unit: l.unit.trim() || "ea",
          unitCostBtn: Number(l.cost) || 0,
          skuId: l.skuId || null,
          receiveUnit: purchaseUomToReceiveUnit(l.unit) ?? null,
        }));
      const res = await postProcurementBill({
        billNo: billNo.trim(),
        billDate,
        supplierId: supplier.supplier.id,
        supplierName: supplier.supplier.name,
        category,
        taxable,
        gst,
        nonTaxable: 0,
        paymentMode: mode,
        journalNo: journalNo.trim() || null,
        advanceId: mode === "cash" ? advanceId : null,
        lines: postedLines,
        idempotencyKey: idem.current,
      });
      if (!res.ok) {
        toast.error("Bill not saved", { description: res.error });
        return;
      }
      toast.success(res.data.replay ? "Bill already saved" : `Bill ${billNo.trim()} saved`, {
        description: formatNu(res.data.total),
      });
      void hydrateInventoryFromApi();
      navigate("/purchases");
    } catch (err) {
      console.error("[purchases] save failed", err);
      toast.error(err instanceof Error ? err.message : "Bill not saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetFrame>
      <SheetRibbon
        title="New bill"
        find={
          <>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-semibold"
              onClick={() => navigate("/purchases")}
            >
              <ArrowLeft className="size-3.5" /> Bills
            </button>
            <input
              list="purchase-suppliers"
              aria-label="Supplier name"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="Supplier…"
              className="min-w-[10rem] flex-1 font-semibold"
            />
            <datalist id="purchase-suppliers">
              {suppliers.map((s) => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
            <input
              aria-label="Invoice number"
              value={billNo}
              onChange={(e) => setBillNo(e.target.value)}
              placeholder="INV…"
              className="w-[7.5rem] font-mono font-semibold"
            />
            <input type="date" aria-label="Bill date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as PurchaseCategoryId)}
            >
              {PURCHASE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            {(["cash", "credit", "bank", "card"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="rounded-md border border-[var(--hos-line)] px-2 py-1 text-[11px] font-bold capitalize"
                style={
                  mode === m
                    ? { background: "var(--hos-primary)", color: "var(--hos-on-primary, #fff)" }
                    : undefined
                }
                onClick={() => setMode(m)}
              >
                {m === "credit" ? "Credit" : m === "cash" ? "Paid" : m}
              </button>
            ))}
            <label className="inline-flex items-center gap-1 text-[11px] font-semibold">
              <input type="checkbox" checked={gstOn} onChange={(e) => setGstOn(e.target.checked)} />
              GST 5%
            </label>
          </>
        }
        totals={`Taxable ${formatNu(taxable)} · GST ${formatNu(gst)} · Total ${formatNu(grand)}`}
        primary={
          <Button size="sm" disabled={saving} onClick={() => void save()} data-testid="purchase-save-bill">
            {saving ? "Saving…" : "Save bill"}
          </Button>
        }
      />
      {mode === "cash" ? (
        <div className="shrink-0 px-2 py-1">
          <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
            Open CFM advance
            <select
              aria-label="Open advance"
              value={advanceId}
              onChange={(e) => setAdvanceId(e.target.value)}
              className="max-w-md rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
            >
              <option value="">Select advance…</option>
              {openAdvances.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.purpose} · {formatNu(a.amountBtn - a.spentBtn - a.changeReturnedBtn)}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      {mode === "bank" ? (
        <div className="shrink-0 px-2 py-1">
          <label className="grid max-w-xs gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
            Journal / cheque
            <input
              aria-label="Journal / cheque"
              value={journalNo}
              onChange={(e) => setJournalNo(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs"
            />
          </label>
        </div>
      ) : null}
      {loadError ? (
        <p className="px-3 py-1 text-xs text-[var(--hos-ruby)]">{loadError}</p>
      ) : null}
      <SheetGrid>
        <div className="hos-sheet-scroll min-h-0 flex-1">
          {skus.length === 0 && lines.every((l) => !l.itemName) ? (
            <p className="px-3 pt-2 text-[11px] text-[var(--hos-ink-3)]">
              Type a product name, or pick a stock SKU. Lines without a SKU post as expense-only.
            </p>
          ) : null}
          <table data-testid="purchase-new-bill-grid">
            <thead>
              <tr>
                <th className="w-8">#</th>
                <th>Product</th>
                <th>SKU</th>
                <th>Unit</th>
                <th className="text-right">Qty</th>
                <th className="text-right">Cost</th>
                <th className="text-right">Total</th>
                <th className="w-8">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => {
                const total = (Number(line.qty) || 0) * (Number(line.cost) || 0);
                return (
                  <tr key={line.key} className="hos-sheet-row">
                    <td className="tabular-nums text-[var(--hos-ink-3)]">{idx + 1}</td>
                    <td>
                      <input
                        aria-label={`Product ${idx + 1}`}
                        value={line.itemName}
                        onChange={(e) => patchLine(line.key, { itemName: e.target.value })}
                        placeholder={idx === 0 ? "Type product name" : "Product"}
                        className="w-full min-w-[10rem] bg-transparent text-xs font-semibold"
                      />
                    </td>
                    <td>
                      <select
                        aria-label={`SKU ${idx + 1}`}
                        value={line.skuId}
                        onChange={(e) => pickSku(line.key, e.target.value)}
                        className="w-full min-w-[8rem] bg-transparent text-xs"
                      >
                        <option value="">No stock</option>
                        {skus.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} · {s.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        aria-label={`Unit ${idx + 1}`}
                        value={UNITS.includes(line.unit as (typeof UNITS)[number]) ? line.unit : "ea"}
                        onChange={(e) => patchLine(line.key, { unit: e.target.value })}
                        className="bg-transparent text-xs"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Qty ${idx + 1}`}
                        value={line.qty}
                        onChange={(e) => patchLine(line.key, { qty: rawAmount(e.target.value) })}
                        className="w-16 bg-transparent text-right text-xs tabular-nums"
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Cost ${idx + 1}`}
                        value={line.cost}
                        onChange={(e) => patchLine(line.key, { cost: rawAmount(e.target.value) })}
                        className="w-20 bg-transparent text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="text-right font-mono text-xs font-semibold tabular-nums">{formatNu(total)}</td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Remove line ${idx + 1}`}
                        className="text-[var(--hos-ink-3)]"
                        onClick={() => setLines((rows) => (rows.length <= 1 ? rows : rows.filter((r) => r.key !== line.key)))}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {lines.length === 0 ? (
            <EmptyState title="No lines" description="Add a product row to start the bill." />
          ) : null}
          <div className="p-2">
            <Button size="sm" variant="secondary" onClick={() => setLines((rows) => [...rows, blankLine()])}>
              <Plus className="mr-1 size-3.5" /> Add line
            </Button>
          </div>
        </div>
      </SheetGrid>
    </SheetFrame>
  );
}

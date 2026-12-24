import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, DeskSidebar } from "@hos-v2/ui";
import { formatNu } from "../lib/front-office-store";
import { PURCHASE_CATEGORIES, purchaseUomToReceiveUnit, type PurchaseCategoryId } from "../lib/fiscal-store";
import { useInventoryStore } from "../lib/inventory-store";
import { hydrateInventoryFromApi } from "../lib/inventory-remote";
import { ensureSupplierRemote, listSuppliersRemote } from "../lib/party-ledger-remote";
import { fetchProcurementAdvances, newIdempotencyKey, postProcurementBill, type ProcurementAdvanceRow } from "../lib/procurement-remote";
import { sessionPropertyId } from "../lib/api";
import { rawAmount } from "../lib/finance-books-api";

type Line = {
  key: string;
  skuId: string;
  itemName: string;
  qty: string;
  unit: string;
  cost: string;
};

function todayThimphu(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Thimphu" });
}

function blankLine(): Line {
  return { key: crypto.randomUUID(), skuId: "", itemName: "", qty: "1", unit: "ea", cost: "" };
}

export function PurchaseBillEntrySidebar({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const skus = useInventoryStore((s) => s.skus);
  const [advances, setAdvances] = useState<ProcurementAdvanceRow[]>([]);
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState(todayThimphu);
  const [supplierName, setSupplierName] = useState("");
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [category, setCategory] = useState<PurchaseCategoryId>("grocery");
  const [mode, setMode] = useState<"cash" | "bank" | "card" | "credit">("credit");
  const [journalNo, setJournalNo] = useState("");
  const [advanceId, setAdvanceId] = useState("");
  const [gstOn, setGstOn] = useState(true);
  const [lines, setLines] = useState<Line[]>([blankLine(), blankLine(), blankLine()]);
  const [saving, setSaving] = useState(false);
  const idem = useRef(newIdempotencyKey());

  useEffect(() => {
    void hydrateInventoryFromApi();
    void listSuppliersRemote().then((res) => {
      if (res.ok) setSuppliers(res.data.suppliers.map((s) => ({ id: s.id, name: s.name })));
      else toast.error(res.error);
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
  const gst = gstOn && category !== "veg_dairy" && category !== "utilities" && category !== "payroll"
    ? Math.round(taxable * 0.05 * 100) / 100
    : 0;
  const grand = Math.round((taxable + gst) * 100) / 100;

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
      onSaved();
    } catch (err) {
      console.error("[purchases] save failed", err);
      toast.error(err instanceof Error ? err.message : "Bill not saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DeskSidebar
      open
      kicker="New bill"
      title="New purchase bill"
      onClose={onClose}
      closeDisabled={saving}
      testId="purchase-new-bill-sidebar"
      width="lg"
      footer={
        <>
          <p className="m-0 mb-2 text-[11px] font-semibold tabular-nums text-[var(--hos-ink)]">
            Taxable {formatNu(taxable)} · GST {formatNu(gst)} · Total {formatNu(grand)}
          </p>
          <Button className="w-full" disabled={saving} onClick={() => void save()} data-testid="purchase-save-bill">
            {saving ? "Saving…" : "Save bill"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
          Supplier
          <input
            list="purchase-suppliers"
            value={supplierName}
            onChange={(e) => setSupplierName(e.target.value)}
            placeholder="Supplier…"
            className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm font-semibold"
          />
          <datalist id="purchase-suppliers">
            {suppliers.map((s) => (
              <option key={s.id} value={s.name} />
            ))}
          </datalist>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
            Bill ref
            <input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="INV" className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
          </label>
          <label className="grid min-w-0 gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
            Date
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
          </label>
        </div>
        <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value as PurchaseCategoryId)} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm">
            {PURCHASE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
          Terms
          <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-sm">
            <option value="credit">Credit AP</option>
            <option value="cash">Cash</option>
            <option value="bank">Bank</option>
            <option value="card">Card</option>
          </select>
        </label>
        {mode === "cash" ? (
          <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
            Open advance
            <select value={advanceId} onChange={(e) => setAdvanceId(e.target.value)} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs">
              <option value="">Select advance…</option>
              {openAdvances.map((a) => (
                <option key={a.id} value={a.id}>{a.purpose} · {formatNu(a.amountBtn - a.spentBtn - a.changeReturnedBtn)}</option>
              ))}
            </select>
          </label>
        ) : null}
        {mode === "bank" ? (
          <label className="grid gap-1 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
            Journal / cheque
            <input value={journalNo} onChange={(e) => setJournalNo(e.target.value)} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-2 text-xs" />
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-xs font-semibold text-[var(--hos-ink)]">
          <input type="checkbox" checked={gstOn} onChange={(e) => setGstOn(e.target.checked)} />
          GST 5%
        </label>

        <p className="m-0 pt-1 text-[10px] font-bold uppercase tracking-wide text-[var(--hos-ink-3)]">Lines</p>
        {lines.map((line, idx) => {
          const total = (Number(line.qty) || 0) * (Number(line.cost) || 0);
          return (
            <div key={line.key} className="grid gap-1.5 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-2">
              <div className="flex items-start gap-1">
                <input
                  value={line.itemName}
                  onChange={(e) => setLines((rows) => rows.map((r) => (r.key === line.key ? { ...r, itemName: e.target.value } : r)))}
                  placeholder={idx === 0 ? "Type product name" : "Product"}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs font-semibold"
                />
                <button
                  type="button"
                  aria-label="Remove line"
                  className="mt-1 shrink-0 text-[var(--hos-ink-3)]"
                  onClick={() => setLines((rows) => (rows.length <= 1 ? rows : rows.filter((r) => r.key !== line.key)))}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <select
                value={line.skuId}
                onChange={(e) => {
                  const sku = skus.find((s) => s.id === e.target.value);
                  setLines((rows) =>
                    rows.map((r) =>
                      r.key === line.key
                        ? { ...r, skuId: e.target.value, itemName: r.itemName || sku?.name || "", unit: sku?.barKind === "spirit" ? "bottle" : r.unit }
                        : r,
                    ),
                  );
                }}
                className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs"
              >
                <option value="">No stock</option>
                {skus.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} · {s.name}</option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="grid min-w-0 gap-0.5 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Qty
                  <input value={line.qty} onChange={(e) => setLines((rows) => rows.map((r) => (r.key === line.key ? { ...r, qty: rawAmount(e.target.value) } : r)))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-right text-xs tabular-nums" />
                </label>
                <label className="grid min-w-0 gap-0.5 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Unit
                  <input value={line.unit} onChange={(e) => setLines((rows) => rows.map((r) => (r.key === line.key ? { ...r, unit: e.target.value } : r)))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-xs" />
                </label>
                <label className="grid min-w-0 gap-0.5 text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
                  Cost
                  <input value={line.cost} onChange={(e) => setLines((rows) => rows.map((r) => (r.key === line.key ? { ...r, cost: rawAmount(e.target.value) } : r)))} className="w-full rounded-lg border border-[var(--hos-line)] bg-[var(--hos-canvas)] px-2 py-1.5 text-right text-xs tabular-nums" />
                </label>
              </div>
              <p className="m-0 text-right text-[11px] font-semibold tabular-nums text-[var(--hos-ink)]">{formatNu(total)}</p>
            </div>
          );
        })}
        <Button size="sm" variant="secondary" onClick={() => setLines((rows) => [...rows, blankLine()])}>
          <Plus className="mr-1 size-3.5" /> Add line
        </Button>
      </div>
    </DeskSidebar>
  );
}

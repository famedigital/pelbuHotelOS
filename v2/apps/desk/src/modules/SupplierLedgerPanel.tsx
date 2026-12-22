import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import { fillOldestFirst, suggestApplyFill } from "@hos-v2/domain";
import { newIdempotencyKey } from "../lib/api";
import { PURCHASE_CATEGORIES } from "../lib/fiscal-store";
import { formatNu } from "../lib/front-office-store";
import {
  fetchPartyOpenItems,
  recordSupplierBill,
  recordSupplierPayment,
  type PartyOpenItems,
} from "../lib/party-ledger-remote";

const round2 = (n: number) => Math.round(n * 100) / 100;
const rawMoney = (v: string) => v.replace(/[^\d.]/g, "");
const todayThimphu = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Thimphu" });

const PAY_METHODS = [
  { id: "bank", label: "Bank transfer" },
  { id: "mbob", label: "mBoB" },
  { id: "cash", label: "Cash" },
  { id: "cheque", label: "Cheque" },
] as const;
type PayMethod = (typeof PAY_METHODS)[number]["id"];

const inputCls = "rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs";
const labelCls = "flex flex-col gap-1 text-[10px] uppercase text-[var(--hos-ink-3)]";

/**
 * Supplier payable, bill-wise: record a credit bill, then pay — type the
 * amount and tick which bills it clears; the rest stays on account.
 * Both post through atomic server commands with a UUID idempotency key.
 */
export function SupplierLedgerPanel({ supplierId, supplierName }: { supplierId: string; supplierName: string }) {
  const [open, setOpen] = useState<PartyOpenItems | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState(todayThimphu());
  const [dueDate, setDueDate] = useState("");
  const [category, setCategory] = useState<string>(PURCHASE_CATEGORIES[0]?.id ?? "grocery");
  const [taxableRaw, setTaxableRaw] = useState("");
  const [gstRaw, setGstRaw] = useState("");
  const [nonTaxRaw, setNonTaxRaw] = useState("");
  const [savingBill, setSavingBill] = useState(false);
  const billIdem = useRef(newIdempotencyKey());

  const [amountRaw, setAmountRaw] = useState("");
  const [method, setMethod] = useState<PayMethod>("bank");
  const [reference, setReference] = useState("");
  const [paidDate, setPaidDate] = useState("");
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [paying, setPaying] = useState(false);
  const payIdem = useRef(newIdempotencyKey());

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchPartyOpenItems("supplier", supplierId);
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error);
      setOpen(null);
      return;
    }
    setLoadError(null);
    setOpen(res.data);
  }, [supplierId]);

  useEffect(() => {
    setApplied({});
    setAmountRaw("");
    setReference("");
    setBillNo("");
    setTaxableRaw("");
    setGstRaw("");
    setNonTaxRaw("");
    billIdem.current = newIdempotencyKey();
    payIdem.current = newIdempotencyKey();
    void load();
  }, [supplierId, load]);

  const taxable = round2(Number(taxableRaw) || 0);
  const gst = round2(Number(gstRaw) || 0);
  const nonTaxable = round2(Number(nonTaxRaw) || 0);
  const billTotal = round2(taxable + gst + nonTaxable);

  const amount = round2(Number(amountRaw) || 0);
  const allocations = useMemo(
    () =>
      Object.entries(applied)
        .map(([targetId, v]) => ({ targetId, amount: round2(Number(v) || 0) }))
        .filter((a) => a.amount > 0.005),
    [applied],
  );
  const allocated = round2(allocations.reduce((s, a) => s + a.amount, 0));
  const onAccount = round2(amount - allocated);
  const overApplied = allocated - amount > 0.005;
  const items = open?.items ?? [];

  const saveBill = async () => {
    if (savingBill) return;
    if (!billNo.trim()) {
      toast.error("Supplier bill number required");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(billDate)) {
      toast.error("Bill date required");
      return;
    }
    if (!(billTotal > 0)) {
      toast.error("Bill total must be more than zero");
      return;
    }
    setSavingBill(true);
    const res = await recordSupplierBill({
      supplierId,
      billNo: billNo.trim(),
      billDate,
      dueDate: dueDate || null,
      category,
      taxable,
      gst,
      nonTaxable,
      idempotencyKey: billIdem.current,
    });
    setSavingBill(false);
    if (!res.ok) {
      toast.error("Bill not recorded", { description: res.error });
      return;
    }
    billIdem.current = newIdempotencyKey();
    toast.success(`Bill ${billNo.trim()} · ${formatNu(res.data.total)} payable to ${supplierName}`);
    setBillNo("");
    setTaxableRaw("");
    setGstRaw("");
    setNonTaxRaw("");
    setDueDate("");
    await load();
  };

  const fillOldest = () => {
    if (!(amount > 0)) {
      toast.error("Type the amount paid first");
      return;
    }
    const lines = fillOldestFirst(
      amount,
      items.map((i) => ({ targetId: i.targetId, pending: i.pending })),
    );
    setApplied(Object.fromEntries(lines.map((l) => [l.targetId, String(l.amount)])));
  };

  const toggle = (targetId: string, pending: number) => {
    setApplied((prev) => {
      if (prev[targetId] !== undefined) {
        const next = { ...prev };
        delete next[targetId];
        return next;
      }
      const already = Object.entries(prev).reduce((s, [, v]) => s + (Number(v) || 0), 0);
      const fill = suggestApplyFill({ paid: amount, pending, alreadyApplied: already });
      return { ...prev, [targetId]: String(fill > 0 ? fill : pending) };
    });
  };

  const pay = async () => {
    if (paying) return;
    if (!(amount > 0)) {
      toast.error("Amount paid required");
      return;
    }
    if (overApplied) {
      toast.error("Applied is more than the amount paid");
      return;
    }
    setPaying(true);
    const res = await recordSupplierPayment({
      supplierId,
      amount,
      method,
      referenceNo: reference.trim() || null,
      paidDate: paidDate || null,
      notes: null,
      allocations,
      idempotencyKey: payIdem.current,
    });
    setPaying(false);
    if (!res.ok) {
      toast.error("Payment not posted", { description: res.error });
      return;
    }
    payIdem.current = newIdempotencyKey();
    toast.success(`Paid ${formatNu(amount)} · ${supplierName}`, {
      description: `${formatNu(res.data.allocated)} to bills · ${formatNu(res.data.onAccount)} on account`,
    });
    setApplied({});
    setAmountRaw("");
    setReference("");
    await load();
  };

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="rounded-xl border border-[var(--hos-line)] p-3">
        <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Record credit bill · {supplierName}</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className={labelCls}>
            Supplier bill no
            <input value={billNo} onChange={(e) => setBillNo(e.target.value)} className={inputCls} />
          </label>
          <label className={labelCls}>
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {PURCHASE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelCls}>
            Bill date
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className={inputCls} />
          </label>
          <label className={labelCls}>
            Due date (blank = supplier terms)
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
          </label>
          <label className={labelCls}>
            Taxable
            <input
              inputMode="decimal"
              value={taxableRaw}
              onChange={(e) => setTaxableRaw(rawMoney(e.target.value))}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className={labelCls}>
            GST
            <input
              inputMode="decimal"
              value={gstRaw}
              onChange={(e) => setGstRaw(rawMoney(e.target.value))}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className={labelCls}>
            Non-taxable
            <input
              inputMode="decimal"
              value={nonTaxRaw}
              onChange={(e) => setNonTaxRaw(rawMoney(e.target.value))}
              className={`${inputCls} font-mono`}
            />
          </label>
          <div className="flex flex-col justify-end text-[11px]">
            <span className="uppercase text-[var(--hos-ink-3)]">Bill total</span>
            <span className="hos-num font-semibold">{formatNu(billTotal)}</span>
          </div>
        </div>
        <Button
          size="sm"
          className="mt-2 w-full"
          disabled={savingBill || !(billTotal > 0) || !billNo.trim()}
          onClick={() => void saveBill()}
        >
          {savingBill ? "Saving…" : "Record bill"}
        </Button>
      </div>

      <div className="rounded-xl border border-[var(--hos-line)] p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Pay supplier · bill-wise</div>
          {open ? (
            <div className="text-[11px] text-[var(--hos-ink-3)]">
              Payable <span className="hos-num font-semibold text-[var(--hos-ink)]">{formatNu(open.outstanding)}</span>
              {open.onAccount > 0.005 ? <> · Advance {formatNu(open.onAccount)}</> : null}
            </div>
          ) : null}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className={labelCls}>
            Amount paid
            <input
              inputMode="decimal"
              value={amountRaw}
              onChange={(e) => setAmountRaw(rawMoney(e.target.value))}
              className={`${inputCls} font-mono`}
            />
          </label>
          <label className={labelCls}>
            Method
            <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} className={inputCls}>
              {PAY_METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelCls}>
            Paid on
            <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} className={inputCls} />
          </label>
          <label className={labelCls}>
            Reference
            <input value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} />
          </label>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Open bills</span>
          <Button size="sm" variant="secondary" disabled={items.length === 0} onClick={fillOldest}>
            Fill oldest first
          </Button>
        </div>
        {loadError ? (
          <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-[var(--hos-ruby,#EF4444)]">
            <span>{loadError}</span>
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        ) : loading && !open ? (
          <p className="m-0 mt-2 text-[12px] text-[var(--hos-ink-3)]">Loading open bills…</p>
        ) : items.length === 0 ? (
          <p className="m-0 mt-2 text-[12px] text-[var(--hos-ink-3)]">
            No open bills — a payment now goes on account as an advance.
          </p>
        ) : (
          <div className="mt-1 max-h-60 overflow-auto rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="text-[10px] uppercase text-[var(--hos-ink-3)]">
                  <th className="px-2 py-1" />
                  <th className="px-2 py-1">Bill</th>
                  <th className="px-2 py-1 text-right">Pending</th>
                  <th className="px-2 py-1 text-right">Apply</th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.targetId} className="border-t border-[var(--hos-line)]">
                    <td className="px-2 py-1">
                      <input
                        type="checkbox"
                        aria-label={`Apply to ${b.refNo}`}
                        checked={applied[b.targetId] !== undefined}
                        onChange={() => toggle(b.targetId, b.pending)}
                      />
                    </td>
                    <td className="px-2 py-1">
                      <div className="font-semibold text-[var(--hos-ink)]">{b.refNo}</div>
                      <div className="text-[11px] text-[var(--hos-ink-3)]">
                        {b.label} · {b.billDate}
                        {b.dueDate ? ` · due ${b.dueDate}` : ""}
                      </div>
                    </td>
                    <td className="hos-num px-2 py-1 text-right">{formatNu(b.pending)}</td>
                    <td className="px-2 py-1 text-right">
                      <input
                        inputMode="decimal"
                        aria-label={`Amount for ${b.refNo}`}
                        value={applied[b.targetId] ?? ""}
                        onChange={(e) =>
                          setApplied((prev) => ({ ...prev, [b.targetId]: rawMoney(e.target.value) }))
                        }
                        className={`${inputCls} w-24 text-right font-mono`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <div className="uppercase text-[var(--hos-ink-3)]">Paid</div>
            <div className="hos-num font-semibold">{formatNu(amount)}</div>
          </div>
          <div>
            <div className="uppercase text-[var(--hos-ink-3)]">To bills</div>
            <div className={`hos-num font-semibold ${overApplied ? "text-[var(--hos-ruby,#EF4444)]" : ""}`}>
              {formatNu(allocated)}
            </div>
          </div>
          <div>
            <div className="uppercase text-[var(--hos-ink-3)]">On account</div>
            <div className="hos-num font-semibold">{formatNu(Math.max(0, onAccount))}</div>
          </div>
        </div>
        <Button
          size="sm"
          className="mt-2 w-full"
          disabled={paying || !(amount > 0) || overApplied}
          onClick={() => void pay()}
        >
          {paying ? "Posting…" : "Post payment"}
        </Button>

        {open && open.vouchers.length > 0 ? (
          <div className="mt-3">
            <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Recent payments</div>
            <ul className="m-0 mt-1 list-none p-0 text-[11px]">
              {open.vouchers.slice(0, 5).map((v) => (
                <li key={v.id} className="flex justify-between gap-2 border-t border-[var(--hos-line)] py-1">
                  <span>
                    {v.voucherDate} · {v.method}
                    {v.referenceNo ? ` · ${v.referenceNo}` : ""}
                  </span>
                  <span className="hos-num">
                    {formatNu(v.amount)}
                    {v.onAccount > 0.005 ? ` (${formatNu(v.onAccount)} on acc.)` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

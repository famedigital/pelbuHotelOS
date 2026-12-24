import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@hos-v2/ui";
import {
  SETTLEMENT_CHANNELS,
  fillOldestFirst,
  suggestApplyFill,
  type SettlementChannel,
} from "@hos-v2/domain";
import { newIdempotencyKey } from "../lib/api";
import { refreshAgentMoneyAfterReceipt } from "../lib/agent-money-refresh";
import { formatNu } from "../lib/front-office-store";
import {
  fetchPartyOpenItems,
  recordAgentReceipt,
  type PartyOpenItems,
} from "../lib/party-ledger-remote";

const round2 = (n: number) => Math.round(n * 100) / 100;
const rawMoney = (v: string) => v.replace(/[^\d.]/g, "");

/**
 * Agent receipt, bill-wise: type the amount received, tick the bills it pays
 * (oldest-first fill by default), optional TDS; the rest stays on account.
 * Posting is server-acked through `agents.recordPayment` — no local money.
 */
export function AgentReceiptPanel({ agentId, agentCode }: { agentId: string; agentCode: string }) {
  const [open, setOpen] = useState<PartyOpenItems | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [amountRaw, setAmountRaw] = useState("");
  const [tdsRaw, setTdsRaw] = useState("");
  const [channel, setChannel] = useState<SettlementChannel>("BNB");
  const [reference, setReference] = useState("");
  const [receivedDate, setReceivedDate] = useState("");
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [posting, setPosting] = useState(false);
  const idemRef = useRef(newIdempotencyKey());

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchPartyOpenItems("agent", agentId);
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error);
      setOpen(null);
      return;
    }
    setLoadError(null);
    setOpen(res.data);
  }, [agentId]);

  useEffect(() => {
    setApplied({});
    setAmountRaw("");
    setTdsRaw("");
    setReference("");
    idemRef.current = newIdempotencyKey();
    void load();
  }, [agentId, load]);

  const amount = round2(Number(amountRaw) || 0);
  const tds = round2(Number(tdsRaw) || 0);
  const gross = round2(amount + tds);
  const allocations = useMemo(
    () =>
      Object.entries(applied)
        .map(([targetId, v]) => ({ targetId, amount: round2(Number(v) || 0) }))
        .filter((a) => a.amount > 0.005),
    [applied],
  );
  const allocated = round2(allocations.reduce((s, a) => s + a.amount, 0));
  const onAccount = round2(gross - allocated);
  const overApplied = allocated - gross > 0.005;
  const items = open?.items ?? [];

  const fillOldest = () => {
    if (!(gross > 0)) {
      toast.error("Type the amount received first");
      return;
    }
    const lines = fillOldestFirst(
      gross,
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
      const fill = suggestApplyFill({ paid: gross, pending, alreadyApplied: already });
      return { ...prev, [targetId]: String(fill > 0 ? fill : pending) };
    });
  };

  const post = async () => {
    if (posting) return;
    if (!(amount > 0)) {
      toast.error("Amount received required");
      return;
    }
    if (overApplied) {
      toast.error("Applied is more than amount + TDS");
      return;
    }
    if (tds > 0.005 && tds - allocated > 0.005) {
      toast.error("TDS can only be applied against bills");
      return;
    }
    setPosting(true);
    const res = await recordAgentReceipt({
      agentId,
      amount,
      tdsAmount: tds,
      channel,
      referenceNo: reference.trim() || null,
      receivedDate: receivedDate || null,
      notes: null,
      allocations,
      idempotencyKey: idemRef.current,
    });
    setPosting(false);
    if (!res.ok) {
      toast.error("Receipt not posted", { description: res.error });
      return;
    }
    idemRef.current = newIdempotencyKey();
    toast.success(`Receipt ${formatNu(amount)} · ${agentCode}`, {
      description: `${formatNu(res.data.allocated)} to bills · ${formatNu(res.data.onAccount)} on account`,
    });
    setApplied({});
    setAmountRaw("");
    setTdsRaw("");
    setReference("");
    await load();
    await refreshAgentMoneyAfterReceipt({
      settlement: res.data.settlement,
      auditMessage: `Agent receipt · ${channel}${reference.trim() ? ` · ${reference.trim()}` : ""} · Nu ${formatNu(amount)}`,
    });
  };

  const inputCls =
    "rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-2 py-1.5 text-xs";

  return (
    <div className="rounded-xl border border-[var(--hos-line)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">
          Receive payment · bill-wise
        </div>
        {open ? (
          <div className="text-[11px] text-[var(--hos-ink-3)]">
            Outstanding <span className="hos-num font-semibold text-[var(--hos-ink)]">{formatNu(open.outstanding)}</span>
            {open.onAccount > 0.005 ? <> · On account {formatNu(open.onAccount)}</> : null}
          </div>
        ) : null}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[10px] uppercase text-[var(--hos-ink-3)]">
          Amount received
          <input
            inputMode="decimal"
            value={amountRaw}
            onChange={(e) => setAmountRaw(rawMoney(e.target.value))}
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="flex flex-col gap-1 text-[10px] uppercase text-[var(--hos-ink-3)]">
          TDS withheld
          <input
            inputMode="decimal"
            value={tdsRaw}
            onChange={(e) => setTdsRaw(rawMoney(e.target.value))}
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="flex flex-col gap-1 text-[10px] uppercase text-[var(--hos-ink-3)]">
          Channel
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as SettlementChannel)}
            className={inputCls}
          >
            {SETTLEMENT_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[10px] uppercase text-[var(--hos-ink-3)]">
          Received on
          <input
            type="date"
            value={receivedDate}
            onChange={(e) => setReceivedDate(e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-[10px] uppercase text-[var(--hos-ink-3)]">
          Bank / journal ref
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
          No open bills — a receipt now goes fully on account.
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
              {items.map((b) => {
                const on = applied[b.targetId] !== undefined;
                return (
                  <tr key={b.targetId} className="border-t border-[var(--hos-line)]">
                    <td className="px-2 py-1">
                      <input
                        type="checkbox"
                        aria-label={`Apply to ${b.refNo}`}
                        checked={on}
                        onChange={() => toggle(b.targetId, b.pending)}
                      />
                    </td>
                    <td className="px-2 py-1">
                      <div className="font-semibold text-[var(--hos-ink)]">{b.refNo}</div>
                      <div className="text-[11px] text-[var(--hos-ink-3)]">
                        {b.label} · {b.billDate}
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
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <div className="uppercase text-[var(--hos-ink-3)]">Amount + TDS</div>
          <div className="hos-num font-semibold">{formatNu(gross)}</div>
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
        disabled={posting || !(amount > 0) || overApplied}
        onClick={() => void post()}
      >
        {posting ? "Posting…" : "Post receipt"}
      </Button>

      {open && open.vouchers.length > 0 ? (
        <div className="mt-3">
          <div className="text-[10px] font-bold uppercase text-[var(--hos-ink-3)]">Recent receipts</div>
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
  );
}

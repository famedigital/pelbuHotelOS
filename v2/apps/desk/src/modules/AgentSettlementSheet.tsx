/**
 * Bulk travel-agent settlement — one remittance (+ TDS withheld) cleared
 * across the agent's open master folios via finance.bulkAgentSettlement.
 */
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  BT_TDS_RATE,
  SETTLEMENT_CHANNELS,
  allocateOldestFirst,
  type SettlementChannel,
} from "@hos-v2/domain";
import { Button } from "@hos-v2/ui";
import { X } from "lucide-react";
import { toast } from "sonner";
import { apiGet, newIdempotencyKey } from "../lib/api";
import { isApiUuid, syncBulkAgentSettlementRemote } from "../lib/fo-remote";
import {
  folioBalance,
  folioTotals,
  useFrontOfficeStore,
  type Stay,
} from "../lib/front-office-store";

const CHANNEL_LABEL: Record<SettlementChannel, string> = {
  Cash: "Cash",
  mBoB: "mBoB",
  mPay: "mPay",
  ePay: "ePay",
  BNB: "BNB bank",
  HDFC: "HDFC",
  DK: "DK bank",
  UPI: "UPI",
  Owner: "Owner direct",
};

type FolioRow = {
  folioId: string;
  label: string;
  checkIn: string;
  balance: number;
  tdsBase: number;
};

type RecentSettlement = {
  id: string;
  agent_name: string;
  channel: string;
  reference_no: string | null;
  gross_amount: string;
  tds_amount: string;
  net_received: string;
  received_date: string;
  folio_count: number;
};

function nu(n: number): string {
  return n.toLocaleString("en-BT", { maximumFractionDigits: 2 });
}

function parseAmount(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function cleanAmount(raw: string): string {
  return raw.replace(/[^\d.]/g, "");
}

export function AgentSettlementSheet({
  open,
  agencyName,
  onClose,
}: {
  open: boolean;
  agencyName: string | null;
  onClose: () => void;
}) {
  const stays = useFrontOfficeStore((s) => s.stays);
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const applyAgencyLineAcks = useFrontOfficeStore((s) => s.applyAgencyLineAcks);

  const [agentName, setAgentName] = useState(agencyName ?? "");
  const [channel, setChannel] = useState<SettlementChannel>("BNB");
  const [referenceNo, setReferenceNo] = useState("");
  const [receivedDate, setReceivedDate] = useState(businessDate);
  const [cashRaw, setCashRaw] = useState("");
  const [tdsRaw, setTdsRaw] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [recent, setRecent] = useState<RecentSettlement[] | null>(null);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();
  const pendingKey = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAgentName(agencyName ?? "");
    setReceivedDate(businessDate);
    setAmounts({});
    setCashRaw("");
    setTdsRaw("");
    setReferenceNo("");
    setNotes("");
    pendingKey.current = null;
    let alive = true;
    apiGet<{ ok: boolean; settlements: RecentSettlement[] }>("/v1/ops/bulk-settlements")
      .then((res) => {
        if (alive) setRecent(res.settlements ?? []);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[settlement] recent list failed", { err: msg });
        if (alive) setRecentError("Recent settlements unavailable");
      });
    return () => {
      alive = false;
    };
  }, [open, agencyName, businessDate]);

  const rows: FolioRow[] = useMemo(() => {
    const target = agentName.trim().toLowerCase();
    if (!target) return [];
    const seen = new Set<string>();
    const out: FolioRow[] = [];
    const sorted = [...stays].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    for (const s of sorted) {
      if (["cancelled", "no_show"].includes(s.status)) continue;
      if ((s.agencyName ?? "").trim().toLowerCase() !== target) continue;
      const folioId = s.apiAgencyFolioId;
      if (!isApiUuid(folioId) || seen.has(folioId)) continue;
      const balance = folioBalance(s, "master");
      if (!(balance > 0)) continue;
      seen.add(folioId);
      const t = folioTotals(s as Stay, "master");
      out.push({
        folioId,
        label: `${s.roomNumber ?? "—"} · ${s.guestName} · ${s.confirmationNo}`,
        checkIn: s.checkIn,
        balance,
        tdsBase: Math.max(0, t.net + t.sc),
      });
    }
    return out;
  }, [stays, agentName]);

  const cash = parseAmount(cashRaw);
  const tds = parseAmount(tdsRaw);
  const total = Math.round((cash + tds) * 100) / 100;
  const allocations = rows
    .map((r) => ({ folioId: r.folioId, amount: parseAmount(amounts[r.folioId] ?? "") }))
    .filter((a) => a.amount > 0);
  const allocated = Math.round(allocations.reduce((s, a) => s + a.amount, 0) * 100) / 100;
  const diff = Math.round((total - allocated) * 100) / 100;
  const overBalance = rows.some(
    (r) => parseAmount(amounts[r.folioId] ?? "") > r.balance + 0.009,
  );
  const canSubmit =
    !isSaving && agentName.trim().length > 0 && total > 0 && allocations.length > 0 && diff === 0 && !overBalance;

  const autoAllocate = () => {
    const plan = allocateOldestFirst(
      total,
      rows.map((r) => ({ folioId: r.folioId, balance: r.balance })),
    );
    setAmounts(Object.fromEntries(plan.map((p) => [p.folioId, String(p.amount)])));
  };

  const suggestTds = () => {
    const chosen = rows.filter((r) => parseAmount(amounts[r.folioId] ?? "") > 0);
    const base = (chosen.length ? chosen : rows).reduce((s, r) => s + r.tdsBase, 0);
    setTdsRaw(String(Math.round(base * BT_TDS_RATE * 100) / 100));
  };

  const submit = () => {
    if (!canSubmit) return;
    if (!pendingKey.current) pendingKey.current = newIdempotencyKey();
    const key = pendingKey.current;
    startSaving(async () => {
      const res = await syncBulkAgentSettlementRemote({
        agentName: agentName.trim(),
        channel,
        referenceNo: referenceNo.trim() || null,
        receivedDate,
        cashReceived: cash,
        tdsAmount: tds,
        notes: notes.trim() || null,
        allocations,
        idempotencyKey: key,
      });
      if (!res.ok) {
        toast.error("Settlement not posted", { description: res.error });
        return;
      }
      pendingKey.current = null;
      applyAgencyLineAcks(
        res.data.folios,
        `Agent settlement · ${CHANNEL_LABEL[channel]}${referenceNo.trim() ? ` · ${referenceNo.trim()}` : ""} · Nu ${nu(res.data.total)}`,
      );
      toast.success(`Settlement posted · Nu ${nu(res.data.total)}`, {
        description: `${res.data.folios.length} folio${res.data.folios.length === 1 ? "" : "s"} · cash Nu ${nu(
          res.data.cashReceived,
        )}${res.data.tdsAmount > 0 ? ` · TDS Nu ${nu(res.data.tdsAmount)}` : ""}`,
      });
      onClose();
    });
  };

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-[rgba(15,23,42,0.55)] p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Agent settlement"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="flex max-h-[94dvh] w-full max-w-[760px] flex-col overflow-hidden rounded-t-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] pb-[env(safe-area-inset-bottom)] shadow-[var(--hos-elevated-shadow)] sm:rounded-2xl sm:pb-0">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--hos-line)] px-4 py-3">
          <div className="min-w-0">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--hos-brass-ink)]">
              Bulk agent settlement
            </p>
            <h2 className="m-0 truncate text-[17px] font-semibold text-[var(--hos-ink)]">
              {agentName.trim() || "Pick agent"}
            </h2>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="!h-9 !min-w-9 !px-2"
            aria-label="Close"
            disabled={isSaving}
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </header>

        <div className="hos-scrollbar-slim min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[12px]">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-[var(--hos-ink-2)]">Travel agent</span>
              <input
                value={agentName}
                onChange={(e) => {
                  setAgentName(e.target.value);
                  setAmounts({});
                }}
                className="hos-input !min-h-10 w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[var(--hos-ink-2)]">Received on</span>
              <input
                type="date"
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="hos-input !min-h-10 w-full"
              />
            </label>
          </div>

          <div className="mt-3">
            <span className="font-medium text-[var(--hos-ink-2)]">Channel</span>
            <div className="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Payment channel">
              {SETTLEMENT_CHANNELS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={channel === c}
                  onClick={() => setChannel(c)}
                  className={`min-h-9 rounded-full border px-3 font-medium ${
                    channel === c
                      ? "border-[var(--hos-primary)] bg-[var(--hos-primary)] text-white"
                      : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                  }`}
                >
                  {CHANNEL_LABEL[c]}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="font-medium text-[var(--hos-ink-2)]">Amount received (Nu)</span>
              <input
                inputMode="decimal"
                value={cashRaw}
                onChange={(e) => setCashRaw(cleanAmount(e.target.value))}
                className="hos-input hos-num !min-h-10 w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="flex items-center justify-between font-medium text-[var(--hos-ink-2)]">
                TDS withheld (Nu)
                <button
                  type="button"
                  onClick={suggestTds}
                  disabled={rows.length === 0}
                  className="text-[11px] font-semibold text-[var(--hos-primary)]"
                >
                  2% of net+SC
                </button>
              </span>
              <input
                inputMode="decimal"
                value={tdsRaw}
                onChange={(e) => setTdsRaw(cleanAmount(e.target.value))}
                className="hos-input hos-num !min-h-10 w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[var(--hos-ink-2)]">Reference / txn no.</span>
              <input
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                maxLength={120}
                className="hos-input !min-h-10 w-full"
              />
            </label>
          </div>

          <div className="mt-3 flex items-center justify-between">
            <span className="font-semibold text-[var(--hos-ink)]">
              Open master folios ({rows.length})
            </span>
            <Button size="sm" variant="secondary" disabled={total <= 0 || rows.length === 0} onClick={autoAllocate}>
              Auto-allocate oldest first
            </Button>
          </div>
          {rows.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-[var(--hos-line)] px-3 py-4 text-center text-[var(--hos-ink-3)]">
              {agentName.trim()
                ? "No open agency balances for this agent."
                : "Enter the travel agent to list open master folios."}
            </p>
          ) : (
            <table className="mt-2 w-full border-collapse">
              <thead>
                <tr className="text-left text-[11px] text-[var(--hos-ink-3)]">
                  <th className="border-b border-[var(--hos-line)] py-1.5 font-medium">Stay</th>
                  <th className="border-b border-[var(--hos-line)] py-1.5 font-medium">Arrival</th>
                  <th className="border-b border-[var(--hos-line)] py-1.5 text-right font-medium">Balance</th>
                  <th className="border-b border-[var(--hos-line)] py-1.5 text-right font-medium">Clear (Nu)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const raw = amounts[r.folioId] ?? "";
                  const over = parseAmount(raw) > r.balance + 0.009;
                  return (
                    <tr key={r.folioId} className="h-10">
                      <td className="border-b border-[var(--hos-line)] pr-2">{r.label}</td>
                      <td className="border-b border-[var(--hos-line)] pr-2 whitespace-nowrap">{r.checkIn}</td>
                      <td className="hos-num border-b border-[var(--hos-line)] pr-2 text-right">{nu(r.balance)}</td>
                      <td className="border-b border-[var(--hos-line)] text-right">
                        <input
                          inputMode="decimal"
                          aria-label={`Clear amount ${r.label}`}
                          value={raw}
                          onChange={(e) =>
                            setAmounts((prev) => ({ ...prev, [r.folioId]: cleanAmount(e.target.value) }))
                          }
                          className={`hos-input hos-num !min-h-9 w-28 text-right ${
                            over ? "!border-[var(--hos-ruby)]" : ""
                          }`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <label className="mt-3 block space-y-1">
            <span className="font-medium text-[var(--hos-ink-2)]">Notes</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={500}
              className="hos-input !min-h-10 w-full"
            />
          </label>

          <section className="mt-4">
            <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--hos-ink-3)]">
              Recent settlements
            </p>
            {recentError ? (
              <p className="m-0 mt-1 text-[var(--hos-ink-3)]">{recentError}</p>
            ) : recent == null ? (
              <p className="m-0 mt-1 text-[var(--hos-ink-3)]">Loading…</p>
            ) : recent.length === 0 ? (
              <p className="m-0 mt-1 text-[var(--hos-ink-3)]">None recorded yet.</p>
            ) : (
              <ul className="m-0 mt-1 list-none p-0">
                {recent.slice(0, 6).map((r) => (
                  <li key={r.id} className="flex justify-between border-b border-[var(--hos-line)] py-1">
                    <span>
                      {r.received_date} · {r.agent_name} · {r.channel}
                      {r.reference_no ? ` · ${r.reference_no}` : ""} · {r.folio_count} folio
                      {r.folio_count === 1 ? "" : "s"}
                    </span>
                    <span className="hos-num">
                      Nu {nu(Number(r.gross_amount))}
                      {Number(r.tds_amount) > 0 ? ` (TDS ${nu(Number(r.tds_amount))})` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hos-line)] px-4 py-3 text-[12px]">
          <span className="hos-num">
            Received + TDS <b>Nu {nu(total)}</b> · allocated Nu {nu(allocated)}
            {diff !== 0 ? (
              <span className="ml-2 font-semibold text-[var(--hos-ruby)]">
                {diff > 0 ? `Nu ${nu(diff)} unallocated` : `Nu ${nu(-diff)} over`}
              </span>
            ) : null}
            {overBalance ? (
              <span className="ml-2 font-semibold text-[var(--hos-ruby)]">Exceeds a folio balance</span>
            ) : null}
          </span>
          <Button size="sm" disabled={!canSubmit} onClick={submit}>
            {isSaving ? "Posting…" : "Post settlement"}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

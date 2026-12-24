/**
 * Bills Receivable / Payable — GoKora bills desk parity.
 * Receivable = travel agents (agency folios); Payable = suppliers (credit bills).
 * List (aging) → party ledger (opening / vouchers / closing) → Bills and
 * Voucher Entry as full-height DeskSidebar slide-overs. Money posts only through server commands.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Printer, RefreshCw, Search, Wallet } from "lucide-react";
import { toast } from "sonner";
import {
  SETTLEMENT_CHANNELS,
  previewPartyVoucher,
  fillOldestFirst,
  suggestApplyFill,
  type SettlementChannel,
} from "@hos-v2/domain";
import { Button, DeskSidebar } from "@hos-v2/ui";
import { newIdempotencyKey } from "../lib/api";
import { refreshAgentMoneyAfterReceipt } from "../lib/agent-money-refresh";
import { useFrontOfficeStore } from "../lib/front-office-store";
import {
  downloadMoneyReceipt,
  moneyReceiptVoucherNo,
  openMoneyReceiptPrint,
  type MoneyReceiptHotel,
  type MoneyReceiptInput,
} from "../lib/money-receipt-print";
import { readDeskProperty, readDeskStaff } from "../lib/desk-session";
import { resolveLogoSrc } from "../lib/rate-share-remote";
import { useSettingsStore } from "../lib/settings-store";
import {
  fetchBillsLedger,
  fetchBillsParties,
  fetchOpenItems,
  fetchPartyVoucher,
  recordAgentReceiptRemote,
  recordSupplierPaymentRemote,
  type BillsSide,
  type DeskBill,
  type DeskPartyRow,
  type LedgerResponse,
  type OpenItem,
  type PartiesResponse,
  type SupplierMethod,
} from "../lib/party-ledger-remote";

const PAGE_SIZE = 50;

function fmtNu(n: number): string {
  return (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function sanitizeAmount(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join("").slice(0, 2)}`;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const AGENT_CHANNEL_LABEL: Record<SettlementChannel, string> = {
  Cash: "Cash",
  mBoB: "mBoB",
  mPay: "mPay",
  ePay: "ePay",
  BNB: "BNB",
  HDFC: "HDFC",
  DK: "DK",
  UPI: "UPI",
  Owner: "Owner direct",
};

const SUPPLIER_METHODS: { id: SupplierMethod; label: string }[] = [
  { id: "cash", label: "Cash" },
  { id: "mbob", label: "mBoB" },
  { id: "bank", label: "Bank" },
  { id: "cheque", label: "Cheque" },
];

type ApplyState = Record<string, { checked: boolean; applyRaw: string }>;

type Slip = {
  voucherId: string;
  voucherNo: string;
  partyName: string;
  partyPhone: string | null;
  date: string;
  paid: number;
  tds: number;
  mop: string;
  reference: string | null;
  notes: string | null;
  applied: { refNo: string; amount: number }[];
  onAccount: number;
};

function hotelPrintProfile(): MoneyReceiptHotel {
  const s = useSettingsStore.getState();
  const property = readDeskProperty();
  return {
    slug: property?.slug ?? "",
    name: s.hotelName,
    dzongkhag: s.dzongkhag,
    address: s.address,
    phone: s.phone,
    email: s.email,
    tpn: s.tpn,
    tradeLicense: s.tradeLicense,
    logoUrl: resolveLogoSrc(s.logoUrl),
    bankName: s.bankName,
    bankAccount: s.bnbAccountNo,
    mbobAccount: s.mbobAccount,
    preparedBy: readDeskStaff()?.fullName ?? "",
    invoiceFooter: s.invoiceFooter,
  };
}

function slipToPrint(side: BillsSide, s: Slip): MoneyReceiptInput {
  return {
    hotel: hotelPrintProfile(),
    side,
    voucherNo: s.voucherNo,
    date: s.date,
    partyName: s.partyName,
    partyPhone: s.partyPhone,
    paid: s.paid,
    tds: s.tds,
    mop: s.mop,
    reference: s.reference,
    notes: s.notes,
    applied: s.applied,
    onAccount: s.onAccount,
    printedAt: new Date(),
  };
}

function canReprintLedgerRow(voucherType: string): boolean {
  return voucherType === "Receipt" || voucherType === "On account" || voucherType === "Payment";
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function mopFromStoredMethod(side: BillsSide, method: string): string {
  if (side === "receivable") {
    return AGENT_CHANNEL_LABEL[method as SettlementChannel] ?? method;
  }
  return SUPPLIER_METHODS.find((m) => m.id === method)?.label ?? method;
}

export function BillsReceivablePayableDesk() {
  const businessDate = useFrontOfficeStore((s) => s.businessDate);
  const [side, setSide] = useState<BillsSide>("receivable");
  const [view, setView] = useState<"list" | "ledger">("list");
  const [asOf, setAsOf] = useState(businessDate);
  const [search, setSearch] = useState("");
  const [pendingMin, setPendingMin] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<PartiesResponse | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);

  const [selected, setSelected] = useState<DeskPartyRow | null>(null);
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [billsOpen, setBillsOpen] = useState(false);
  const [billsFilter, setBillsFilter] = useState<"all" | "unpaid" | "partial" | "paid">("all");

  const [voucherOpen, setVoucherOpen] = useState(false);
  const [openItems, setOpenItems] = useState<OpenItem[]>([]);
  const [openOutstanding, setOpenOutstanding] = useState(0);
  const [openLoading, setOpenLoading] = useState(false);
  const [paidRaw, setPaidRaw] = useState("");
  const [tdsRaw, setTdsRaw] = useState("");
  const [agentChannel, setAgentChannel] = useState<SettlementChannel>("Cash");
  const [supplierMethod, setSupplierMethod] = useState<SupplierMethod>("cash");
  const [reference, setReference] = useState("");
  const [voucherDate, setVoucherDate] = useState(businessDate);
  const [notes, setNotes] = useState("");
  const [applies, setApplies] = useState<ApplyState>({});
  const [lastSlip, setLastSlip] = useState<Slip | null>(null);
  const [isSaving, startSaving] = useTransition();
  const pendingKey = useRef<string | null>(null);

  const loadList = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setListError("Offline — connect to load bills");
      return;
    }
    setListLoading(true);
    setListError(null);
    try {
      const res = await fetchBillsParties(side, asOf || businessDate);
      setList(res);
    } catch (err) {
      console.error("[bills-desk] parties load failed", { side, err: errText(err) });
      setListError("Could not load accounts. Check connection and refresh.");
    } finally {
      setListLoading(false);
    }
  }, [side, asOf, businessDate]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadLedger = useCallback(
    async (party: DeskPartyRow) => {
      setLedgerLoading(true);
      setLedgerError(null);
      try {
        const res = await fetchBillsLedger(side, party.partyId, from || undefined, to || undefined);
        setLedger(res);
      } catch (err) {
        console.error("[bills-desk] ledger load failed", { side, partyId: party.partyId, err: errText(err) });
        setLedgerError("Could not load the ledger. Refresh to retry.");
      } finally {
        setLedgerLoading(false);
      }
    },
    [side, from, to],
  );

  useEffect(() => {
    if (view === "ledger" && selected) void loadLedger(selected);
  }, [view, selected, loadLedger]);

  const filteredRows = useMemo(() => {
    const rows = list?.rows ?? [];
    const q = search.trim().toLowerCase();
    const min = Number(pendingMin) || 0;
    return rows.filter(
      (r) =>
        (!q || r.name.toLowerCase().includes(q) || (r.phone ?? "").includes(q)) &&
        r.aging.pending >= min,
    );
  }, [list, search, pendingMin]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pageRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openLedger = (row: DeskPartyRow) => {
    setSelected(row);
    setFrom("");
    setTo("");
    setLedger(null);
    setBillsOpen(false);
    setVoucherOpen(false);
    setLastSlip(null);
    setView("ledger");
  };

  const backToList = () => {
    setView("list");
    setSelected(null);
    setLedger(null);
    setVoucherOpen(false);
    setBillsOpen(false);
    void loadList();
  };

  const switchSide = (next: BillsSide) => {
    if (next === side) return;
    setSide(next);
    setPage(1);
    setView("list");
    setSelected(null);
    setLedger(null);
    setVoucherOpen(false);
    setBillsOpen(false);
  };

  const exportCsv = () => {
    const head = ["Account", "Pending", "0-30", "31-60", "61-90", "90+", "Not due", "On account", "Age", "Open bills"];
    const lines = [head.join(",")].concat(
      filteredRows.map((r) =>
        [
          csvCell(r.name),
          r.aging.pending.toFixed(2),
          r.aging.b0_30.toFixed(2),
          r.aging.b31_60.toFixed(2),
          r.aging.b61_90.toFixed(2),
          r.aging.b90_plus.toFixed(2),
          r.aging.notDue.toFixed(2),
          r.onAccount.toFixed(2),
          String(r.aging.oldestAgeDays),
          String(r.aging.openBillCount),
        ].join(","),
      ),
    );
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `bills-${side}-${asOf}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const openVoucher = async () => {
    if (!selected) return;
    setVoucherOpen(true);
    setBillsOpen(false);
    setPaidRaw("");
    setTdsRaw("");
    setReference("");
    setNotes("");
    setVoucherDate(businessDate);
    setApplies({});
    setLastSlip(null);
    pendingKey.current = null;
    setOpenLoading(true);
    try {
      const res = await fetchOpenItems(side, selected.partyId);
      setOpenItems(res.items);
      setOpenOutstanding(res.outstanding);
    } catch (err) {
      console.error("[bills-desk] open items failed", { side, partyId: selected.partyId, err: errText(err) });
      setOpenItems([]);
      toast.error("Could not load open bills");
    } finally {
      setOpenLoading(false);
    }
  };

  const paid = round2(Number(paidRaw) || 0);
  const tds = side === "receivable" ? round2(Number(tdsRaw) || 0) : 0;
  const gross = round2(paid + tds);
  const applyList = openItems.map((b) => {
    const st = applies[b.targetId];
    return { targetId: b.targetId, pending: b.pending, apply: st?.checked ? round2(Number(st.applyRaw) || 0) : 0 };
  });
  const preview = previewPartyVoucher({
    outstanding: openOutstanding,
    paid: gross,
    applies: applyList,
    allowOnAccount: true,
  });
  const nonCash = side === "receivable" ? agentChannel !== "Cash" && agentChannel !== "Owner" : supplierMethod !== "cash";
  const refMissing = nonCash && !reference.trim();
  const tdsTooHigh = tds > 0 && tds - preview.allocated > 0.009;
  const canSave = preview.ok && !refMissing && !tdsTooHigh && !isSaving && paid > 0;

  const toggleBill = (b: OpenItem) => {
    setApplies((prev) => {
      const cur = prev[b.targetId];
      if (cur?.checked) return { ...prev, [b.targetId]: { checked: false, applyRaw: "" } };
      const already = Object.entries(prev).reduce(
        (s, [id, v]) => (id !== b.targetId && v.checked ? s + (Number(v.applyRaw) || 0) : s),
        0,
      );
      const fill = suggestApplyFill({ paid: gross, pending: b.pending, alreadyApplied: already });
      return { ...prev, [b.targetId]: { checked: true, applyRaw: fill > 0 ? String(fill) : "" } };
    });
  };

  const fillOldest = () => {
    const plan = fillOldestFirst(
      gross,
      openItems.map((b) => ({ targetId: b.targetId, pending: b.pending })),
    );
    setApplies(Object.fromEntries(plan.map((p) => [p.targetId, { checked: true, applyRaw: String(p.amount) }])));
  };

  const submitVoucher = () => {
    if (!selected || !canSave) return;
    if (!pendingKey.current) pendingKey.current = newIdempotencyKey();
    const key = pendingKey.current;
    const allocations = applyList.filter((a) => a.apply > 0).map((a) => ({ targetId: a.targetId, amount: a.apply }));
    const refByTarget = new Map(openItems.map((b) => [b.targetId, b.refNo]));
    const mopLabel = side === "receivable" ? AGENT_CHANNEL_LABEL[agentChannel] : SUPPLIER_METHODS.find((m) => m.id === supplierMethod)!.label;
    startSaving(async () => {
      const res =
        side === "receivable"
          ? await recordAgentReceiptRemote({
              agentId: selected.partyId,
              amount: paid,
              tdsAmount: tds,
              channel: agentChannel,
              referenceNo: reference.trim() || null,
              receivedDate: voucherDate,
              notes: notes.trim() || null,
              allocations,
              idempotencyKey: key,
            })
          : await recordSupplierPaymentRemote({
              supplierId: selected.partyId,
              amount: paid,
              method: supplierMethod,
              referenceNo: reference.trim() || null,
              paidDate: voucherDate,
              notes: notes.trim() || null,
              allocations,
              idempotencyKey: key,
            });
      if (!res.ok) {
        toast.error("Voucher not saved", { description: res.error });
        return;
      }
      pendingKey.current = null;
      setLastSlip({
        voucherId: res.data.voucherId,
        voucherNo: moneyReceiptVoucherNo(side, res.data.voucherId),
        partyName: ledger?.party.name ?? selected.name,
        partyPhone: ledger?.party.phone ?? selected.phone,
        date: voucherDate,
        paid,
        tds,
        mop: mopLabel,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
        applied: res.data.allocations.map((a) => ({ refNo: refByTarget.get(a.targetId) ?? "—", amount: a.amount })),
        onAccount: res.data.onAccount,
      });
      toast.success(`${side === "payable" ? "Payment" : "Receipt"} saved · Nu ${fmtNu(gross)}`, {
        description:
          res.data.onAccount > 0.005
            ? `Nu ${fmtNu(res.data.allocated)} to bills · Nu ${fmtNu(res.data.onAccount)} on account`
            : `${res.data.allocations.length} bill${res.data.allocations.length === 1 ? "" : "s"} cleared`,
      });
      setApplies({});
      setPaidRaw("");
      setTdsRaw("");
      setReference("");
      try {
        const fresh = await fetchOpenItems(side, selected.partyId);
        setOpenItems(fresh.items);
        setOpenOutstanding(fresh.outstanding);
      } catch (err) {
        console.error("[bills-desk] open items refresh failed", { err: errText(err) });
      }
      void loadLedger(selected);
      if (side === "receivable") {
        void refreshAgentMoneyAfterReceipt({
          settlement: res.data.settlement,
          auditMessage: `Agent receipt · ${mopLabel}${reference.trim() ? ` · ${reference.trim()}` : ""} · Nu ${fmtNu(gross)}`,
        });
      }
    });
  };

  const printSlip = (slip: Slip | null = lastSlip) => {
    if (!slip) return;
    if (!openMoneyReceiptPrint(slipToPrint(side, slip))) {
      toast.error("Allow pop-ups to print the money receipt");
    }
  };

  const downloadSlip = (slip: Slip | null = lastSlip) => {
    if (!slip) return;
    try {
      downloadMoneyReceipt(slipToPrint(side, slip));
      toast.success(`${side === "payable" ? "Payment voucher" : "Money receipt"} downloaded`);
    } catch (err) {
      console.error("[bills-desk] receipt download failed", err);
      toast.error("Could not download the money receipt", { description: errText(err) });
    }
  };

  const slipFromLedgerRow = async (row: {
    date: string;
    amount: number;
    voucherType: string;
    vchNo: string;
    label: string;
    appliedTo?: { refNo: string; amount: number }[];
    voucherId?: string | null;
  }): Promise<Slip | null> => {
    if (!selected || !canReprintLedgerRow(row.voucherType)) return null;
    if (row.voucherId) {
      try {
        const snap = await fetchPartyVoucher(row.voucherId);
        const v = snap.voucher;
        return {
          voucherId: v.voucherId,
          voucherNo: v.voucherNo,
          partyName: v.partyName,
          partyPhone: v.partyPhone,
          date: v.date,
          paid: v.paid,
          tds: v.tds,
          mop: mopFromStoredMethod(side, v.method),
          reference: v.reference,
          notes: v.notes,
          applied: v.applied,
          onAccount: v.onAccount,
        };
      } catch (err) {
        console.error("[bills-desk] voucher snapshot failed", { voucherId: row.voucherId, err: errText(err) });
        toast.error("Could not load the saved voucher", { description: errText(err) });
        return null;
      }
    }
    return {
      voucherId: row.vchNo,
      voucherNo: row.vchNo,
      partyName: ledger?.party.name ?? selected.name,
      partyPhone: ledger?.party.phone ?? selected.phone,
      date: row.date,
      paid: row.amount,
      tds: 0,
      mop: row.label || row.voucherType,
      reference: null,
      notes: row.voucherType === "On account" ? "On account" : null,
      applied: row.appliedTo ?? [],
      onAccount: row.voucherType === "On account" ? row.amount : 0,
    };
  };

  const reprintLedgerRow = (row: Parameters<typeof slipFromLedgerRow>[0]) => {
    void slipFromLedgerRow(row).then((slip) => {
      if (slip) printSlip(slip);
    });
  };

  const downloadLedgerRow = (row: Parameters<typeof slipFromLedgerRow>[0]) => {
    void slipFromLedgerRow(row).then((slip) => {
      if (slip) downloadSlip(slip);
    });
  };

  const statusBills: DeskBill[] = useMemo(() => {
    const bills = ledger?.bills ?? [];
    return billsFilter === "all" ? bills : bills.filter((b) => b.status === billsFilter);
  }, [ledger, billsFilter]);

  const totals = list?.totals;
  const partyLabel = side === "payable" ? "We owe" : "Agent owes";

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="bills-receivable-payable-desk">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] p-0.5 text-[12px] font-medium">
          {(["receivable", "payable"] as const).map((s) => (
            <button
              key={s}
              type="button"
              data-testid={`bills-tab-${s}`}
              onClick={() => switchSide(s)}
              className={`min-h-9 rounded-md px-3 ${
                side === s ? "bg-[var(--hos-primary)] text-white" : "text-[var(--hos-ink-2)]"
              }`}
            >
              {s === "receivable" ? "Receivable" : "Payable"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {totals ? (
            <>
              <span className="rounded-md bg-[var(--hos-cell)] px-2 py-1 hos-num">
                {side === "payable" ? "Open AP" : "Open AR"} <b>Nu {fmtNu(totals.pending)}</b>
              </span>
              <span className="rounded-md bg-[var(--hos-cell)] px-2 py-1 hos-num">Not due Nu {fmtNu(totals.notDue)}</span>
              <span className="rounded-md bg-[var(--hos-cell)] px-2 py-1 hos-num">On account Nu {fmtNu(list?.onAccount ?? 0)}</span>
              <span className="rounded-md bg-[var(--hos-cell)] px-2 py-1">{list?.rows.length ?? 0} parties</span>
            </>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            disabled={listLoading || ledgerLoading}
            onClick={() => (view === "list" ? void loadList() : selected && void loadLedger(selected))}
          >
            <RefreshCw className={`size-3.5 ${listLoading || ledgerLoading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          {view === "list" ? (
            <Button size="sm" variant="secondary" disabled={filteredRows.length === 0} onClick={exportCsv} data-testid="bills-excel">
              <Download className="size-3.5" /> Excel
            </Button>
          ) : null}
        </div>
      </div>

      {view === "list" ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-auto">
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-3 text-[12px]">
            <label className="flex flex-col gap-1 text-[var(--hos-ink-2)]">
              As of
              <input
                type="date"
                value={asOf}
                onChange={(e) => {
                  setAsOf(e.target.value);
                  setPage(1);
                }}
                className="hos-input !min-h-9"
                data-testid="bills-as-of"
              />
            </label>
            <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-[var(--hos-ink-2)]">
              Find account
              <span className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--hos-ink-3)]" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") (e.target as HTMLInputElement).blur();
                  }}
                  placeholder={side === "payable" ? "Supplier name or phone" : "Travel agent name"}
                  className="hos-input !min-h-9 w-full !pl-7"
                  data-testid="bills-search"
                />
              </span>
            </label>
            <label className="flex w-32 flex-col gap-1 text-[var(--hos-ink-2)]">
              Pending ≥ Nu
              <input
                inputMode="decimal"
                value={pendingMin}
                onChange={(e) => {
                  setPendingMin(sanitizeAmount(e.target.value));
                  setPage(1);
                }}
                className="hos-input hos-num !min-h-9"
              />
            </label>
          </div>

          {listError ? (
            <p className="rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-[12px] text-[var(--hos-ruby)]">{listError}</p>
          ) : null}
          {side === "receivable" && (list?.unassigned.count ?? 0) > 0 ? (
            <p className="rounded-lg border border-[var(--hos-brass)] px-3 py-2 text-[12px] text-[var(--hos-ink-2)]">
              {list!.unassigned.count} agency folio{list!.unassigned.count === 1 ? "" : "s"} (Nu {fmtNu(list!.unassigned.pending)}) have
              no travel agent linked — link the agent on the reservation to collect them here.
            </p>
          ) : null}

          <div className="overflow-x-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
            <table className="min-w-full text-left text-[12px]" data-testid="bills-party-table">
              <thead className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Account</th>
                  <th className="px-3 py-2 text-right font-medium">Pending</th>
                  <th className="px-3 py-2 text-right font-medium">0–30</th>
                  <th className="px-3 py-2 text-right font-medium">31–60</th>
                  <th className="px-3 py-2 text-right font-medium">61–90</th>
                  <th className="px-3 py-2 text-right font-medium">90+</th>
                  <th className="px-3 py-2 text-right font-medium">Not due</th>
                  <th className="px-3 py-2 text-right font-medium">Age</th>
                  <th className="px-3 py-2 text-right font-medium">Bills</th>
                </tr>
              </thead>
              <tbody>
                {listLoading && pageRows.length === 0 ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`sk-${i}`} className="border-b border-[var(--hos-line)]">
                      <td colSpan={9} className="px-3 py-2">
                        <div className="h-4 w-full animate-pulse rounded bg-[var(--hos-line)]" />
                      </td>
                    </tr>
                  ))
                ) : pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-8 text-center text-[var(--hos-ink-3)]">
                      {side === "payable"
                        ? "No open supplier bills. Credit purchase bills saved in Purchases appear here."
                        : "No open travel-agent receivables."}
                    </td>
                  </tr>
                ) : (
                  pageRows.map((row) => (
                    <tr
                      key={row.partyId}
                      data-testid={`bills-party-${row.partyId}`}
                      tabIndex={0}
                      className="cursor-pointer border-b border-[var(--hos-line)] hover:bg-[var(--hos-line)]/40 focus:bg-[var(--hos-line)]/40"
                      onDoubleClick={() => openLedger(row)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") openLedger(row);
                      }}
                    >
                      <td className="px-3 py-2">
                        <div className="font-medium text-[var(--hos-ink)]">{row.name}</div>
                        {row.phone ? <div className="text-[11px] text-[var(--hos-ink-3)]">{row.phone}</div> : null}
                        {row.onAccount > 0.005 ? (
                          <div className="text-[11px] text-[var(--hos-emerald)]">On account Nu {fmtNu(row.onAccount)}</div>
                        ) : null}
                      </td>
                      <td className="hos-num px-3 py-2 text-right font-semibold">{fmtNu(row.aging.pending)}</td>
                      <td className="hos-num px-3 py-2 text-right">{fmtNu(row.aging.b0_30)}</td>
                      <td className="hos-num px-3 py-2 text-right">{fmtNu(row.aging.b31_60)}</td>
                      <td className="hos-num px-3 py-2 text-right">{fmtNu(row.aging.b61_90)}</td>
                      <td className={`hos-num px-3 py-2 text-right ${row.aging.b90_plus > 0 ? "font-semibold text-[var(--hos-ruby)]" : ""}`}>
                        {fmtNu(row.aging.b90_plus)}
                      </td>
                      <td className="hos-num px-3 py-2 text-right text-[var(--hos-ink-3)]">{fmtNu(row.aging.notDue)}</td>
                      <td className="hos-num px-3 py-2 text-right">{row.aging.oldestAgeDays}</td>
                      <td className="hos-num px-3 py-2 text-right">{row.aging.openBillCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-[12px] text-[var(--hos-ink-3)]">
            <span>
              Page {page} of {totalPages} · {filteredRows.length} parties · as of {asOf} · double-click or Enter opens the ledger
            </span>
            <div className="flex gap-1">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Previous page">
                <ChevronLeft className="size-3.5" />
              </Button>
              <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-2">
          <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" variant="secondary" onClick={backToList} data-testid="bills-back-list">
              <ArrowLeft className="size-3.5" /> All accounts
            </Button>
            <Button size="sm" onClick={() => void openVoucher()} data-testid="bills-voucher-entry">
              <Wallet className="size-3.5" /> Voucher Entry
            </Button>
          </div>

          <div className="rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)] px-4 py-3 text-[12px]">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--hos-ink)]" data-testid="bills-ledger-party">
              {ledger?.party.name ?? selected?.name}
            </h2>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              <div>
                <div className="text-[var(--hos-ink-3)]">Opening</div>
                <div className="hos-num font-medium">Nu {fmtNu(ledger?.opening ?? 0)}</div>
              </div>
              <div>
                <div className="text-[var(--hos-ink-3)]">Closing / Bal</div>
                <div className="hos-num font-medium" data-testid="bills-closing-nu">Nu {fmtNu(ledger?.closing ?? 0)}</div>
              </div>
              <div>
                <div className="text-[var(--hos-ink-3)]">{partyLabel}</div>
                <div className="hos-num font-medium">Nu {fmtNu(ledger?.outstanding ?? 0)}</div>
              </div>
              <div>
                <div className="text-[var(--hos-ink-3)]">On account</div>
                <div className="hos-num font-medium text-[var(--hos-emerald)]">Nu {fmtNu(selected?.onAccount ?? 0)}</div>
              </div>
              <div>
                <div className="text-[var(--hos-ink-3)]">Bills</div>
                <button
                  type="button"
                  data-testid="bills-count-chip"
                  onClick={() => {
                    setBillsFilter("all");
                    setBillsOpen(true);
                    setVoucherOpen(false);
                  }}
                  className="text-left font-semibold text-[var(--hos-primary)] hover:underline"
                >
                  {ledger?.billSummary.counts.total ?? 0}
                  <span className="ml-1 text-[10px] font-normal text-[var(--hos-ink-3)]">
                    · {ledger?.billSummary.counts.unpaid ?? 0} unpaid · {ledger?.billSummary.counts.paid ?? 0} paid
                  </span>
                </button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-1 text-[var(--hos-ink-3)]">
                From
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="hos-input !min-h-8" />
              </label>
              <label className="inline-flex items-center gap-1 text-[var(--hos-ink-3)]">
                To
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="hos-input !min-h-8" />
              </label>
            </div>
          </div>

          {ledgerError ? (
            <p className="rounded-lg border border-[var(--hos-ruby)] px-3 py-2 text-[12px] text-[var(--hos-ruby)]">{ledgerError}</p>
          ) : null}

          <div className="overflow-x-auto overflow-y-auto rounded-xl border border-[var(--hos-line)] bg-[var(--hos-cell)]">
            <table className="min-w-full text-left text-[12px]" data-testid="bills-ledger-table">
              <thead className="border-b border-[var(--hos-line)] text-[var(--hos-ink-3)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Vouchers</th>
                  <th className="px-3 py-2 font-medium">Vch No</th>
                  <th className="px-3 py-2 font-medium">Voucher Type</th>
                  <th className="px-3 py-2 text-right font-medium">Debit</th>
                  <th className="px-3 py-2 text-right font-medium">Credit</th>
                  <th className="px-3 py-2 text-right font-medium">Balance</th>
                  <th className="px-3 py-2 font-medium">Print</th>
                </tr>
              </thead>
              <tbody>
                {ledgerLoading && !ledger ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center text-[var(--hos-ink-3)]">Loading ledger…</td>
                  </tr>
                ) : ledger ? (
                  <>
                    <tr className="border-b border-[var(--hos-line)] bg-[var(--hos-line)]/30">
                      <td className="px-3 py-1.5">—</td>
                      <td className="px-3 py-1.5 font-medium">Opening Balance</td>
                      <td className="px-3 py-1.5">—</td>
                      <td className="px-3 py-1.5">Opening</td>
                      <td className="hos-num px-3 py-1.5 text-right">{ledger.opening > 0.005 ? fmtNu(ledger.opening) : ""}</td>
                      <td className="hos-num px-3 py-1.5 text-right">{ledger.opening < -0.005 ? fmtNu(-ledger.opening) : ""}</td>
                      <td className="hos-num px-3 py-1.5 text-right font-medium">{fmtNu(ledger.opening)}</td>
                      <td />
                    </tr>
                    {ledger.rows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-3 py-6 text-center text-[var(--hos-ink-3)]">No vouchers in this period</td>
                      </tr>
                    ) : (
                      ledger.rows.map((r) => (
                        <tr key={r.id} className="border-b border-[var(--hos-line)]">
                          <td className="hos-num px-3 py-1.5">{r.date}</td>
                          <td className="px-3 py-1.5">
                            <div>{r.label}</div>
                            {r.appliedTo && r.appliedTo.length > 0 ? (
                              <div className="text-[10px] text-[var(--hos-ink-3)]">
                                → {r.appliedTo.map((a) => `${a.refNo} Nu ${fmtNu(a.amount)}`).join(", ")}
                              </div>
                            ) : r.voucherType === "On account" ? (
                              <div className="text-[10px] text-[var(--hos-ink-3)]">On account</div>
                            ) : null}
                          </td>
                          <td className="px-3 py-1.5 font-medium text-[var(--hos-primary)]">{r.vchNo}</td>
                          <td className="px-3 py-1.5">{r.voucherType}</td>
                          <td className="hos-num px-3 py-1.5 text-right">{r.debit > 0 ? fmtNu(r.debit) : ""}</td>
                          <td className="hos-num px-3 py-1.5 text-right">{r.credit > 0 ? fmtNu(r.credit) : ""}</td>
                          <td className="hos-num px-3 py-1.5 text-right font-medium">{fmtNu(r.balance)}</td>
                          <td className="px-3 py-1.5">
                            {canReprintLedgerRow(r.voucherType) ? (
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  className="text-[11px] font-semibold text-[var(--hos-primary)]"
                                  data-testid={`bills-reprint-${r.id}`}
                                  onClick={() => reprintLedgerRow(r)}
                                >
                                  Print
                                </button>
                                <button
                                  type="button"
                                  className="text-[11px] font-semibold text-[var(--hos-primary)]"
                                  data-testid={`bills-download-${r.id}`}
                                  onClick={() => downloadLedgerRow(r)}
                                >
                                  Download
                                </button>
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-[var(--hos-line)]/30">
                      <td className="px-3 py-1.5">—</td>
                      <td className="px-3 py-1.5 font-medium">Closing Balance</td>
                      <td className="px-3 py-1.5">—</td>
                      <td className="px-3 py-1.5">Closing</td>
                      <td />
                      <td />
                      <td className="hos-num px-3 py-1.5 text-right font-semibold">{fmtNu(ledger.closing)}</td>
                      <td />
                    </tr>
                  </>
                ) : null}
              </tbody>
            </table>
          </div>
          </div>

          {billsOpen && ledger ? (
            <DeskSidebar
              open
              kicker="Bills"
              title={ledger.party.name}
              subtitle={`${ledger.billSummary.counts.total} total · ${ledger.billSummary.counts.unpaid} unpaid · ${ledger.billSummary.counts.partial} partial paid · ${ledger.billSummary.counts.paid} paid`}
              onClose={() => setBillsOpen(false)}
              testId="bills-status-modal"
              width="lg"
            >
              <div className="mb-2 flex flex-wrap gap-1">
                {(
                  [
                    ["all", "All", ledger.billSummary.all],
                    ["unpaid", "Unpaid", ledger.billSummary.unpaid],
                    ["partial", "Partial paid", ledger.billSummary.partialPaid],
                    ["paid", "Paid", ledger.billSummary.paid],
                  ] as const
                ).map(([key, label, nu]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setBillsFilter(key)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      billsFilter === key ? "bg-[var(--hos-primary)] text-white" : "bg-[var(--hos-line)]/50 text-[var(--hos-ink-2)]"
                    }`}
                  >
                    {label} <span className="hos-num opacity-80">Nu {fmtNu(nu)}</span>
                  </button>
                ))}
              </div>
              <div>
                {statusBills.length === 0 ? (
                  <p className="py-8 text-center text-[12px] text-[var(--hos-ink-3)]">No bills</p>
                ) : (
                  <table className="min-w-full text-left text-[12px]" data-testid="bills-status-table">
                    <thead className="sticky top-0 border-b border-[var(--hos-line)] bg-[var(--hos-cell)] text-[var(--hos-ink-3)]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Inv</th>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Detail</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                        <th className="px-3 py-2 text-right font-medium">Pending</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statusBills.map((b) => (
                        <tr key={b.targetId} className="border-b border-[var(--hos-line)]">
                          <td className="px-3 py-2 font-semibold text-[var(--hos-primary)]">{b.refNo}</td>
                          <td className="hos-num px-3 py-2">{b.billDate}</td>
                          <td className="px-3 py-2 text-[var(--hos-ink-3)]">{b.label}</td>
                          <td className="hos-num px-3 py-2 text-right">{fmtNu(b.amount)}</td>
                          <td className="hos-num px-3 py-2 text-right">{fmtNu(Math.max(0, b.pending))}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                b.status === "paid"
                                  ? "text-[var(--hos-emerald)]"
                                  : b.status === "partial"
                                    ? "text-[var(--hos-brass-ink)]"
                                    : "text-[var(--hos-ruby)]"
                              }`}
                            >
                              {b.status === "partial" ? "partial paid" : b.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </DeskSidebar>
          ) : voucherOpen ? (
            <DeskSidebar
              open
              kicker={side === "payable" ? "Payment" : "Receipt"}
              title={side === "payable" ? "Payment voucher" : "Money receipt"}
              onClose={() => setVoucherOpen(false)}
              closeDisabled={isSaving}
              testId="bills-voucher-panel"
              footer={
                <>
                  {lastSlip ? (
                    <div className="mb-2 flex flex-col gap-2">
                      <Button size="sm" variant="secondary" className="w-full" onClick={() => downloadSlip()} data-testid="bills-slip-download">
                        <Download className="size-3.5" /> Download {side === "payable" ? "voucher" : "receipt"} · Nu {fmtNu(lastSlip.paid + lastSlip.tds)}
                      </Button>
                      <Button size="sm" variant="secondary" className="w-full" onClick={() => printSlip()} data-testid="bills-slip-print">
                        <Printer className="size-3.5" /> {side === "payable" ? "Print voucher" : "Print receipt"} · Nu {fmtNu(lastSlip.paid + lastSlip.tds)}
                      </Button>
                    </div>
                  ) : null}
                  <Button className="w-full" disabled={!canSave} onClick={submitVoucher} data-testid="bills-voucher-submit">
                    {isSaving ? "Saving…" : "Save voucher"}
                  </Button>
                </>
              }
            >
              <div className="flex flex-col gap-2 text-[12px]">
              <p className="m-0 text-[var(--hos-ink-2)]" data-testid="bills-due-now">
                Due now <b className="hos-num">Nu {fmtNu(openOutstanding)}</b>
              </p>

              <div className="mb-2 grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[var(--hos-ink-2)]">
                  {side === "payable" ? "Paid amount (Nu)" : "Received amount (Nu)"}
                  <input
                    value={paidRaw}
                    onChange={(e) => setPaidRaw(sanitizeAmount(e.target.value))}
                    inputMode="decimal"
                    className="hos-input hos-num !min-h-9"
                    data-testid="bills-voucher-amount"
                  />
                </label>
                {side === "receivable" ? (
                  <label className="flex flex-col gap-1 text-[var(--hos-ink-2)]">
                    TDS withheld (Nu)
                    <input
                      value={tdsRaw}
                      onChange={(e) => setTdsRaw(sanitizeAmount(e.target.value))}
                      inputMode="decimal"
                      className="hos-input hos-num !min-h-9"
                    />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1 text-[var(--hos-ink-2)]">
                    Date
                    <input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} className="hos-input !min-h-9" />
                  </label>
                )}
              </div>
              {side === "receivable" ? (
                <label className="mb-2 flex flex-col gap-1 text-[var(--hos-ink-2)]">
                  Date
                  <input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} className="hos-input !min-h-9" />
                </label>
              ) : null}

              <div className="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Mode of payment">
                {side === "receivable"
                  ? SETTLEMENT_CHANNELS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={agentChannel === c}
                        onClick={() => setAgentChannel(c)}
                        className={`min-h-8 rounded-md border px-2.5 font-semibold ${
                          agentChannel === c ? "border-[var(--hos-emerald)] text-[var(--hos-emerald)]" : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                        }`}
                      >
                        {AGENT_CHANNEL_LABEL[c]}
                      </button>
                    ))
                  : SUPPLIER_METHODS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={supplierMethod === m.id}
                        onClick={() => setSupplierMethod(m.id)}
                        className={`min-h-8 rounded-md border px-2.5 font-semibold ${
                          supplierMethod === m.id ? "border-[var(--hos-emerald)] text-[var(--hos-emerald)]" : "border-[var(--hos-line)] text-[var(--hos-ink-2)]"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
              </div>
              <label className="mb-2 flex flex-col gap-1 text-[var(--hos-ink-2)]">
                {nonCash ? "Journal / RRNO / cheque no. (required)" : "Reference (optional)"}
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  maxLength={120}
                  className={`hos-input !min-h-9 ${refMissing && paid > 0 ? "!border-[var(--hos-ruby)]" : ""}`}
                  data-testid="bills-voucher-journal"
                />
              </label>

              <div className="mb-2 space-y-1.5" data-testid="bills-credit-list">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Open {side === "payable" ? "purchase" : "agency"} bills</span>
                  <button
                    type="button"
                    className="text-[11px] font-semibold text-[var(--hos-primary)] disabled:opacity-40"
                    disabled={gross <= 0 || openItems.length === 0}
                    onClick={fillOldest}
                  >
                    Fill oldest first
                  </button>
                </div>
                {openLoading ? (
                  <p className="text-[var(--hos-ink-3)]">Loading open bills…</p>
                ) : openItems.length === 0 ? (
                  <p className="text-[var(--hos-ink-3)]">No open bills — the amount will be kept on account.</p>
                ) : (
                  <ul className="m-0 max-h-52 list-none space-y-1.5 overflow-y-auto p-0">
                    {openItems.map((b) => {
                      const st = applies[b.targetId] ?? { checked: false, applyRaw: "" };
                      const after = preview.billAfter.find((x) => x.targetId === b.targetId);
                      return (
                        <li key={b.targetId} className="rounded-lg border border-[var(--hos-line)] px-2 py-1.5">
                          <label className="flex cursor-pointer items-start gap-2">
                            <input
                              type="checkbox"
                              checked={st.checked}
                              onChange={() => toggleBill(b)}
                              className="mt-0.5"
                              data-testid={`bills-check-${b.targetId}`}
                            />
                            <span className="flex-1">
                              <span className="font-medium">{b.refNo}</span>
                              <span className="text-[var(--hos-ink-3)]">
                                {" "}
                                · {b.billDate} · pending <span className="hos-num">Nu {fmtNu(b.pending)}</span>
                                {b.label ? ` · ${b.label}` : ""}
                              </span>
                            </span>
                          </label>
                          {st.checked ? (
                            <div className="mt-1 flex items-center gap-2 pl-6">
                              <span className="text-[var(--hos-ink-3)]">Apply Nu</span>
                              <input
                                value={st.applyRaw}
                                onChange={(e) =>
                                  setApplies((prev) => ({
                                    ...prev,
                                    [b.targetId]: { checked: true, applyRaw: sanitizeAmount(e.target.value) },
                                  }))
                                }
                                inputMode="decimal"
                                className="hos-input hos-num !min-h-8 w-28"
                                data-testid={`bills-apply-${b.targetId}`}
                              />
                              {after ? <span className="hos-num text-[var(--hos-ink-3)]">→ {fmtNu(after.pendingAfter)}</span> : null}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="rounded-lg border border-[var(--hos-line)] px-2 py-1.5" data-testid="bills-live-bal">
                  <div>
                    Applied to bills: <b className="hos-num">Nu {fmtNu(preview.allocated)}</b>
                  </div>
                  <div>
                    Kept on account: <b className="hos-num">Nu {fmtNu(preview.ok ? preview.onAccount : Math.max(0, gross - preview.allocated))}</b>
                  </div>
                  <div>
                    Bills pending after save: <b className="hos-num" data-testid="bills-bal-after">Nu {fmtNu(preview.balanceAfter)}</b>
                  </div>
                  {!preview.ok && preview.error && paid > 0 ? <div className="mt-1 text-[var(--hos-ruby)]">{preview.error}</div> : null}
                  {tdsTooHigh ? <div className="mt-1 text-[var(--hos-ruby)]">TDS must be applied to bills — tick bills covering at least the TDS.</div> : null}
                </div>
              </div>

              <label className="mb-3 flex flex-col gap-1 text-[var(--hos-ink-2)]">
                Notes
                <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className="hos-input !min-h-9" />
              </label>

              </div>
            </DeskSidebar>
          ) : null}
        </div>
      )}
    </div>
  );
}

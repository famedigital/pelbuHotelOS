/**
 * Hospitality Pay — table-aware settle sheet.
 * Cash (change), mBoB/QR (JRNO), Card, Room charge (guest folio), Credit (manager PIN), Split.
 * Server recomputes the bill from its own menu prices; this sheet never sends a price.
 */
import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Plus, Trash2, X } from "lucide-react";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";
import type { HospitalityPartyDto } from "../../lib/pos-hosp/hospitality-client";
import {
  POS_BILL_PAPERS,
  readLastPosBillPaper,
  whatsappPhoneDigits,
} from "../../lib/pos-bill-output";
import type { PosBillPaper } from "../../lib/pos-thermal-print";

export type HospitalityPayLegMop = "cash" | "qr" | "card" | "credit";
export type HospitalityPayMop = HospitalityPayLegMop | "room" | "split";

export type HospitalityPaySplitRow = {
  mop: HospitalityPayLegMop;
  amountNu: number;
  journal?: string;
};

export type HospitalityInHouseRoom = {
  bookingId: string;
  roomNumber: string;
  guestName: string;
};

export type HospitalityPayConfirmPayload = {
  mop: HospitalityPayMop;
  cashGivenNu?: number;
  journal?: string;
  partyName?: string;
  bookingId?: string;
  managerPin?: string;
  stockOverridePin?: string;
  splits?: HospitalityPaySplitRow[];
  paper: PosBillPaper;
  whatsappPhone?: string;
};

type SplitDraftRow = {
  id: number;
  mop: HospitalityPayLegMop;
  amountRaw: string;
  journal: string;
};

type Props = {
  open: boolean;
  tableLabel: string;
  channel?: string;
  /** Server bill total (net + service charge + GST). */
  dueNu: number;
  lineCount: number;
  parties?: HospitalityPartyDto[];
  rooms?: HospitalityInHouseRoom[];
  busy?: boolean;
  error?: string;
  /** Server refused settle with STOCK_SHORT; ask for a manager PIN override. */
  stockShort?: boolean;
  onClose: () => void;
  onPickTable: () => void;
  onCreateParty?: (input: {
    name: string;
    mobile?: string;
  }) => Promise<{ ok: true; party: HospitalityPartyDto } | { ok: false; error: string }>;
  onConfirm: (payload: HospitalityPayConfirmPayload) => void;
};

function digitsOnly(raw: string): string {
  const next = raw.replace(/[^\d.]/g, "");
  const parts = next.split(".");
  return parts.length <= 1 ? next : `${parts[0]}.${parts.slice(1).join("").slice(0, 2)}`;
}

function makeEvenSplits(totalNu: number, count: number, defaultMop: HospitalityPayLegMop): SplitDraftRow[] {
  const n = Math.max(2, Math.min(8, Math.floor(count)));
  const base = Math.floor((totalNu / n) * 100) / 100;
  const rows: SplitDraftRow[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const amt = i === n - 1 ? Math.round((totalNu - acc) * 100) / 100 : base;
    acc = Math.round((acc + amt) * 100) / 100;
    rows.push({
      id: i + 1,
      mop: i === 0 && n === 2 && defaultMop === "cash" ? "cash" : n === 2 && defaultMop === "cash" ? "qr" : defaultMop,
      amountRaw: amt > 0 ? String(amt) : "",
      journal: "",
    });
  }
  return rows;
}

export function HospitalityPaySheet({
  open,
  tableLabel,
  channel,
  dueNu,
  lineCount,
  parties = [],
  rooms = [],
  busy,
  error,
  stockShort = false,
  onClose,
  onPickTable,
  onCreateParty,
  onConfirm,
}: Props) {
  const reduce = useReducedMotion();
  const [mop, setMop] = useState<HospitalityPayMop>("cash");
  /** Blank box — raw digits only while typing (no live commas). Blank = exact cash. */
  const [cashGivenRaw, setCashGivenRaw] = useState("");
  const [singleJournal, setSingleJournal] = useState("");
  const [roomQuery, setRoomQuery] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [managerPin, setManagerPin] = useState("");
  const [stockPin, setStockPin] = useState("");
  const [partyId, setPartyId] = useState("");
  const [partyQuery, setPartyQuery] = useState("");
  const [newPartyOpen, setNewPartyOpen] = useState(false);
  const [newPartyName, setNewPartyName] = useState("");
  const [newPartyMobile, setNewPartyMobile] = useState("");
  const [newPartyBusy, setNewPartyBusy] = useState(false);
  const [newPartyErr, setNewPartyErr] = useState("");
  const [splitRows, setSplitRows] = useState<SplitDraftRow[]>([]);
  const [nextRowId, setNextRowId] = useState(10);
  const [paper, setPaper] = useState<PosBillPaper>("thermal");
  const [whatsappPhone, setWhatsappPhone] = useState("");

  const hasTable = Boolean(tableLabel && tableLabel !== "Walk-in");
  const isOffFloor = channel === "takeaway" || channel === "delivery";
  const payDueNu = Math.round(dueNu * 100) / 100;
  const cashGivenNu =
    cashGivenRaw === "" || cashGivenRaw === "." ? null : Math.round(Number(cashGivenRaw) * 100) / 100;
  const cashShort = mop === "cash" && cashGivenNu != null && cashGivenNu + 1e-9 < payDueNu;
  const changeNu =
    mop === "cash" && cashGivenNu != null && !cashShort
      ? Math.round((cashGivenNu - payDueNu) * 100) / 100
      : 0;
  const filteredRooms = useMemo(() => {
    const q = roomQuery.trim().toLowerCase();
    const list = q
      ? rooms.filter(
          (r) => r.roomNumber.toLowerCase().includes(q) || r.guestName.toLowerCase().includes(q),
        )
      : rooms;
    return list.slice(0, 40);
  }, [rooms, roomQuery]);

  const parsedSplits = useMemo<HospitalityPaySplitRow[]>(
    () =>
      splitRows
        .map((r) => ({
          mop: r.mop,
          amountNu: Math.round(Math.max(0, Number(r.amountRaw === "" || r.amountRaw === "." ? 0 : r.amountRaw) || 0) * 100) / 100,
          journal: r.mop === "qr" ? r.journal.trim() || undefined : undefined,
        }))
        .filter((r) => r.amountNu > 0),
    [splitRows],
  );

  const splitSum = useMemo(
    () => Math.round(parsedSplits.reduce((n, r) => n + r.amountNu, 0) * 100) / 100,
    [parsedSplits],
  );

  const needsParty =
    mop === "credit" || (mop === "split" && splitRows.some((r) => r.mop === "credit" && Number(r.amountRaw) > 0));
  const partyName = (parties.find((p) => p.id === partyId)?.name ?? partyId).trim();
  const partyOk = !needsParty || (Boolean(partyName) && managerPin.trim().length >= 4);
  const splitOk =
    mop !== "split" ||
    (parsedSplits.length >= 2 &&
      Math.abs(splitSum - payDueNu) < 0.005 &&
      parsedSplits.every((s) => s.mop !== "qr" || Boolean(s.journal)));
  const journalOk = mop !== "qr" || Boolean(singleJournal.trim());
  const roomOk = mop !== "room" || Boolean(bookingId);
  const whatsappOk = paper !== "whatsapp" || whatsappPhoneDigits(whatsappPhone).length >= 8;
  const canConfirm =
    !busy &&
    payDueNu > 0 &&
    (hasTable || isOffFloor) &&
    splitOk &&
    partyOk &&
    journalOk &&
    roomOk &&
    whatsappOk &&
    (!stockShort || stockPin.trim().length >= 4) &&
    !cashShort;

  const filteredParties = useMemo(() => {
    const q = partyQuery.trim().toLowerCase();
    if (!q) return parties.slice(0, 30);
    return parties
      .filter((p) => p.name.toLowerCase().includes(q) || p.mobile.toLowerCase().includes(q))
      .slice(0, 30);
  }, [parties, partyQuery]);

  const channelLabel =
    channel === "takeaway" ? "Takeaway" : channel === "delivery" ? "Delivery" : "Dine-in";
  const title = hasTable ? `Table ${tableLabel}` : isOffFloor ? channelLabel : "Which table?";

  useEffect(() => {
    if (open) {
      setMop("cash");
      setCashGivenRaw("");
      setSingleJournal("");
      setRoomQuery("");
      setBookingId("");
      setManagerPin("");
      setStockPin("");
      setPartyId("");
      setPartyQuery("");
      setNewPartyOpen(false);
      setNewPartyName("");
      setNewPartyMobile("");
      setNewPartyBusy(false);
      setNewPartyErr("");
      setSplitRows([]);
      setNextRowId(10);
      setPaper(readLastPosBillPaper());
      setWhatsappPhone("");
    }
  }, [open]);

  useEffect(() => {
    if (!open || paper !== "whatsapp" || whatsappPhone.trim()) return;
    const partyMobile = parties.find((p) => p.id === partyId)?.mobile?.trim() ?? "";
    if (partyMobile) setWhatsappPhone(partyMobile);
  }, [open, paper, partyId, parties, whatsappPhone]);

  function buildPayload(): HospitalityPayConfirmPayload {
    return {
      mop,
      cashGivenNu: mop === "cash" && cashGivenNu != null ? cashGivenNu : undefined,
      journal: mop === "qr" ? singleJournal.trim() || undefined : undefined,
      partyName: needsParty ? partyName || undefined : undefined,
      managerPin: needsParty ? managerPin.trim() || undefined : undefined,
      bookingId: mop === "room" ? bookingId || undefined : undefined,
      splits: mop === "split" ? parsedSplits : undefined,
      stockOverridePin: stockShort && stockPin.trim() ? stockPin.trim() : undefined,
      paper,
      whatsappPhone: paper === "whatsapp" ? whatsappPhone.trim() : undefined,
    };
  }

  useEffect(() => {
    if (!open) return;
    function onConfirmHotkey() {
      if (!canConfirm) return;
      playMechanicalClick();
      onConfirm(buildPayload());
    }
    window.addEventListener("hos:hosp-pay-confirm", onConfirmHotkey);
    return () => window.removeEventListener("hos:hosp-pay-confirm", onConfirmHotkey);
  });

  if (!open) return null;

  function applyDivide(count: number, defaultMop: HospitalityPayLegMop = "qr") {
    playMechanicalClick();
    setSplitRows(makeEvenSplits(payDueNu, count, defaultMop));
    setNextRowId(count + 10);
  }

  function addSplitRow() {
    playMechanicalClick();
    const rem = Math.max(0, Math.round((payDueNu - splitSum) * 100) / 100);
    setSplitRows((prev) => [
      ...prev,
      { id: nextRowId, mop: "qr", amountRaw: rem > 0 ? String(rem) : "", journal: "" },
    ]);
    setNextRowId((n) => n + 1);
  }

  function removeSplitRow(id: number) {
    playMechanicalClick();
    setSplitRows((prev) => (prev.length > 2 ? prev.filter((r) => r.id !== id) : prev));
  }

  function patchSplitRow(id: number, patch: Partial<SplitDraftRow>) {
    setSplitRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" data-testid="hospitality-pay-sheet" data-overlay>
      <motion.button
        type="button"
        className="absolute inset-0 bg-slate-950/45"
        aria-label="Dismiss"
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        onClick={onClose}
      />
      <motion.div
        className="relative z-10 flex max-h-[min(92dvh,780px)] w-full max-w-lg flex-col overflow-hidden rounded-t-[1.75rem] bg-[color:var(--canvas-bg)] shadow-[0_-24px_60px_rgba(15,23,42,0.24)] dark:bg-slate-950"
        role="dialog"
        aria-modal="true"
        aria-label="Pay table"
        initial={reduce ? false : { y: 48 }}
        animate={{ y: 0 }}
        transition={
          reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36, mass: 0.8 }
        }
      >
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-slate-300/90 dark:bg-slate-600" />

        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">Paying for</p>
            <h2 className="font-display mt-1 text-[1.75rem] font-semibold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h2>
            <p className="mt-1 text-[12px] text-slate-400">
              {lineCount} items · {channelLabel}
              {hasTable ? ` · ${tableLabel}` : ""}
            </p>
          </div>
          <button
            type="button"
            className="rounded-full bg-white p-2.5 text-slate-500 shadow-sm ring-1 ring-slate-900/5 cursor-pointer dark:bg-slate-900 dark:ring-white/10"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-2">
          {!hasTable && !isOffFloor ? (
            <div className="rounded-[1.25rem] bg-amber-50 px-4 py-3 ring-1 ring-amber-200/80 dark:bg-amber-950/30 dark:ring-amber-500/30">
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">Which table?</p>
              <p className="mt-1 text-[12px] text-amber-800/80 dark:text-amber-200/70">
                Pick a floor table before settling — or open Walk-in / Takeaway from Floor.
              </p>
              <button
                type="button"
                className="mt-3 w-full rounded-2xl bg-slate-900 py-3 text-[13px] font-semibold text-white cursor-pointer"
                onClick={() => {
                  playMechanicalClick();
                  onPickTable();
                }}
              >
                Choose table
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-[1.25rem] bg-white px-4 py-3.5 text-left shadow-sm ring-1 ring-slate-900/5 cursor-pointer dark:bg-slate-900 dark:ring-white/10"
              onClick={() => {
                playMechanicalClick();
                onPickTable();
              }}
            >
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">Table</p>
                <p className="mt-0.5 text-[15px] font-semibold text-slate-900 dark:text-white">
                  {hasTable ? tableLabel : channelLabel}
                </p>
              </div>
              <span className="text-[12px] font-medium text-[color:var(--jewel-pine)]">Change</span>
            </button>
          )}

          <div className="rounded-[1.25rem] bg-slate-900 px-4 py-4 text-white dark:bg-white dark:text-slate-900">
            <p className="text-[10px] font-medium uppercase tracking-[0.16em] opacity-60">Due</p>
            <p className="font-display mt-1 text-4xl font-semibold tabular-nums tracking-tight" data-testid="hospitality-pay-due">
              Nu {payDueNu.toFixed(0)}
            </p>
            <p className="mt-1 text-[11px] opacity-60">Includes service charge &amp; GST as per property tax policy</p>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">Method</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["cash", "Cash"],
                  ["qr", "mBoB / QR"],
                  ["card", "Card"],
                  ["room", "Room"],
                  ["credit", "Credit"],
                  ["split", "Split / Multi"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`hospitality-pay-${id}`}
                  className={`rounded-2xl px-1 py-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                    mop === id
                      ? "bg-[color:var(--jewel-pine)] text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-900/8 dark:bg-slate-900 dark:text-slate-300 dark:ring-white/10"
                  }`}
                  onClick={() => {
                    playMechanicalClick();
                    setMop(id);
                    if (id === "split" && splitRows.length < 2) {
                      setSplitRows(makeEvenSplits(payDueNu, 2, "cash"));
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {mop === "cash" ? (
            <label className="block rounded-[1.25rem] bg-white px-4 py-3 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10">
              <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                Cash given Nu (blank = exact)
              </span>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                data-testid="hospitality-pay-cash-given"
                value={cashGivenRaw}
                onChange={(e) => setCashGivenRaw(digitsOnly(e.target.value))}
                className="mt-1 w-full bg-transparent font-display text-2xl font-semibold tabular-nums tracking-tight text-slate-900 outline-none dark:text-white"
              />
              {cashShort ? (
                <span className="mt-1 block text-[11px] font-medium text-rose-600">
                  Cash short — need Nu {payDueNu.toFixed(0)}
                </span>
              ) : changeNu > 0 ? (
                <span className="mt-1 block text-[12px] font-semibold tabular-nums text-[color:var(--jewel-pine)]" data-testid="hospitality-pay-change">
                  Change Nu {changeNu.toFixed(0)}
                </span>
              ) : null}
            </label>
          ) : null}

          {mop === "room" ? (
            <div className="rounded-[1.25rem] bg-white p-3.5 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10" data-testid="hospitality-pay-room-panel">
              <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                In-house room · posts to guest folio
              </span>
              <input
                type="text"
                autoComplete="off"
                placeholder="Room or guest name…"
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
                className="mt-2 w-full rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 dark:bg-slate-800 dark:text-white"
              />
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {filteredRooms.length === 0 ? (
                  <p className="py-1.5 text-[12px] text-slate-400">No in-house guests match.</p>
                ) : (
                  filteredRooms.map((r) => (
                    <button
                      key={r.bookingId}
                      type="button"
                      data-testid={`hospitality-room-${r.roomNumber}`}
                      onClick={() => {
                        playMechanicalClick();
                        setBookingId(r.bookingId);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] cursor-pointer ${
                        bookingId === r.bookingId
                          ? "bg-[color:var(--jewel-pine)] text-white"
                          : "bg-slate-50 text-slate-800 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                      }`}
                    >
                      <span className="font-semibold">Room {r.roomNumber}</span>
                      <span className="ml-2 truncate text-[12px] opacity-80">{r.guestName}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {mop === "qr" ? (
            <label className="block rounded-[1.25rem] bg-white px-4 py-3 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10">
              <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                Journal / JRNO
              </span>
              <input
                type="text"
                autoComplete="off"
                data-testid="hospitality-pay-journal"
                placeholder="mBoB / mPAY journal no."
                value={singleJournal}
                onChange={(e) => setSingleJournal(e.target.value)}
                className="mt-1 w-full bg-transparent text-[15px] font-semibold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 dark:text-white"
              />
            </label>
          ) : null}

          {mop === "split" ? (
            <div className="space-y-2.5" data-testid="hospitality-pay-split">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                  Divide by people
                </span>
                <div className="flex items-center gap-1.5">
                  {[2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      data-testid={`hospitality-split-div-${n}`}
                      className={`rounded-xl px-2.5 py-1 text-[12px] font-semibold cursor-pointer ${
                        splitRows.length === n
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                          : "bg-white text-slate-600 ring-1 ring-slate-900/10 dark:bg-slate-900 dark:text-slate-300"
                      }`}
                      onClick={() => applyDivide(n, "qr")}
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="hospitality-split-add"
                    className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1 text-[12px] font-semibold text-[color:var(--jewel-pine)] ring-1 ring-slate-900/10 cursor-pointer dark:bg-slate-900"
                    onClick={addSplitRow}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {splitRows.map((row, idx) => (
                  <div
                    key={row.id}
                    data-testid={`hospitality-split-row-${idx}`}
                    className="rounded-[1.15rem] bg-white p-3 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Payer {idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        {(["qr", "cash", "card", "credit"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                              row.mop === m
                                ? "bg-[color:var(--jewel-pine)] text-white"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                            onClick={() => patchSplitRow(row.id, { mop: m })}
                          >
                            {m === "qr" ? "QR" : m === "cash" ? "Cash" : m === "card" ? "Card" : "Credit"}
                          </button>
                        ))}
                        {splitRows.length > 2 ? (
                          <button
                            type="button"
                            aria-label={`Remove payer ${idx + 1}`}
                            className="ml-1 rounded-lg p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            onClick={() => removeSplitRow(row.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-[0.85fr_1.15fr] gap-2">
                      <label className="block rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                        <span className="text-[9px] font-medium uppercase tracking-[0.12em] text-slate-400">
                          Amount Nu
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          data-testid={`hospitality-split-amt-${idx}`}
                          value={row.amountRaw}
                          onChange={(e) => patchSplitRow(row.id, { amountRaw: digitsOnly(e.target.value) })}
                          className="mt-0.5 w-full bg-transparent font-display text-lg font-semibold tabular-nums text-slate-900 outline-none dark:text-white"
                        />
                      </label>

                      {row.mop === "qr" ? (
                        <label className="block rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                          <span className="text-[9px] font-medium uppercase tracking-[0.12em] text-slate-400">
                            JRNO #{idx + 1}
                          </span>
                          <input
                            type="text"
                            autoComplete="off"
                            data-testid={`hospitality-split-jrno-${idx}`}
                            placeholder="Journal no."
                            value={row.journal}
                            onChange={(e) => patchSplitRow(row.id, { journal: e.target.value })}
                            className="mt-0.5 w-full bg-transparent text-[14px] font-semibold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 dark:text-white"
                          />
                        </label>
                      ) : (
                        <div className="flex items-center rounded-xl bg-slate-50/60 px-3 text-[12px] text-slate-400 dark:bg-slate-800/40">
                          {row.mop === "cash"
                            ? "Cash tendered"
                            : row.mop === "card"
                              ? "Card swipe"
                              : "Posts to customer credit"}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {!splitOk ? (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  Payments must equal Nu {payDueNu.toFixed(0)} (now Nu {splitSum.toFixed(0)})
                </p>
              ) : null}
            </div>
          ) : null}

          {needsParty ? (
            <div
              className="rounded-[1.25rem] bg-white p-3.5 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10"
              data-testid="hospitality-credit-party"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                  Credit customer
                </span>
                {onCreateParty ? (
                  <button
                    type="button"
                    data-testid="hospitality-party-new-toggle"
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-[color:var(--jewel-pine)] cursor-pointer dark:bg-slate-800"
                    onClick={() => {
                      playMechanicalClick();
                      setNewPartyErr("");
                      if (!newPartyOpen && partyQuery.trim() && !newPartyName.trim()) {
                        setNewPartyName(partyQuery.trim());
                      }
                      setNewPartyOpen((v) => !v);
                    }}
                  >
                    <Plus className="h-3 w-3" /> {newPartyOpen ? "Cancel" : "New customer"}
                  </button>
                ) : null}
              </div>

              {newPartyOpen && onCreateParty ? (
                <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/70">
                  <input
                    type="text"
                    autoComplete="off"
                    data-testid="hospitality-party-new-name"
                    placeholder="Customer / party name *"
                    value={newPartyName}
                    onChange={(e) => setNewPartyName(e.target.value)}
                    className="w-full rounded-lg bg-white px-3 py-2 text-[13px] font-medium text-slate-900 outline-none ring-1 ring-slate-900/10 placeholder:text-slate-400 dark:bg-slate-900 dark:text-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="tel"
                      autoComplete="off"
                      data-testid="hospitality-party-new-mobile"
                      placeholder="Phone (optional)"
                      value={newPartyMobile}
                      onChange={(e) => setNewPartyMobile(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg bg-white px-3 py-2 text-[13px] text-slate-900 outline-none ring-1 ring-slate-900/10 placeholder:text-slate-400 dark:bg-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={newPartyBusy || !newPartyName.trim()}
                      data-testid="hospitality-party-new-save"
                      className="shrink-0 rounded-lg bg-[color:var(--jewel-pine)] px-3.5 py-2 text-[12px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                      onClick={async () => {
                        if (!newPartyName.trim()) return;
                        playMechanicalClick();
                        setNewPartyBusy(true);
                        setNewPartyErr("");
                        const res = await onCreateParty({
                          name: newPartyName.trim(),
                          mobile: newPartyMobile.trim() || undefined,
                        });
                        setNewPartyBusy(false);
                        if (!res.ok) {
                          setNewPartyErr(res.error);
                          return;
                        }
                        setPartyId(res.party.id);
                        setPartyQuery(res.party.name);
                        setNewPartyOpen(false);
                        setNewPartyName("");
                        setNewPartyMobile("");
                      }}
                    >
                      {newPartyBusy ? "Saving…" : "Save"}
                    </button>
                  </div>
                  {newPartyErr ? (
                    <p className="text-[11px] font-medium text-rose-600 dark:text-rose-300">
                      {newPartyErr}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <input
                type="text"
                autoComplete="off"
                placeholder="Search customer name or phone…"
                value={partyQuery}
                onChange={(e) => setPartyQuery(e.target.value)}
                className="mt-2 w-full rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 dark:bg-slate-800 dark:text-white"
              />
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                {filteredParties.length === 0 ? (
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <p className="text-[12px] text-slate-400">
                      {partyQuery.trim()
                        ? `No customer "${partyQuery.trim()}"`
                        : "No customers yet."}
                    </p>
                    {onCreateParty && partyQuery.trim() ? (
                      <button
                        type="button"
                        disabled={newPartyBusy}
                        data-testid="hospitality-party-quick-save"
                        className="shrink-0 rounded-lg bg-[color:var(--jewel-pine)] px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                        onClick={async () => {
                          const name = partyQuery.trim();
                          if (!name) return;
                          playMechanicalClick();
                          setNewPartyBusy(true);
                          setNewPartyErr("");
                          const res = await onCreateParty({ name });
                          setNewPartyBusy(false);
                          if (!res.ok) {
                            setNewPartyErr(res.error);
                            return;
                          }
                          setPartyId(res.party.id);
                          setPartyQuery(res.party.name);
                          setNewPartyOpen(false);
                        }}
                      >
                        {newPartyBusy ? "Saving…" : `+ Save "${partyQuery.trim()}"`}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  filteredParties.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        playMechanicalClick();
                        setPartyId(p.id);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] cursor-pointer ${
                        partyId === p.id
                          ? "bg-[color:var(--jewel-pine)] text-white"
                          : "bg-slate-50 text-slate-800 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200"
                      }`}
                    >
                      <span className="font-semibold truncate">{p.name}</span>
                      <span className="ml-2 shrink-0 text-[11px] opacity-75 tabular-nums">
                        {p.mobile || (p.outstandingNu > 0 ? `Due Nu ${p.outstandingNu.toFixed(0)}` : "")}
                      </span>
                    </button>
                  ))
                )}
              </div>
              <label className="mt-2 block rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
                <span className="text-[9px] font-medium uppercase tracking-[0.12em] text-slate-400">
                  Manager PIN (credit)
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  data-testid="hospitality-credit-pin"
                  value={managerPin}
                  onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, ""))}
                  className="mt-0.5 w-full bg-transparent text-[15px] font-semibold tracking-[0.3em] text-slate-900 outline-none dark:text-white"
                />
              </label>
              {!partyOk ? (
                <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  Select a customer and enter the manager PIN to post credit.
                </p>
              ) : null}
            </div>
          ) : null}

          <div data-testid="hospitality-pay-paper">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">Paper</p>
            <div className="grid grid-cols-3 gap-2">
              {POS_BILL_PAPERS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`hospitality-pay-paper-${opt.id}`}
                  className={`rounded-2xl px-1 py-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                    paper === opt.id
                      ? "bg-[color:var(--jewel-pine)] text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-900/8 dark:bg-slate-900 dark:text-slate-300 dark:ring-white/10"
                  }`}
                  onClick={() => {
                    playMechanicalClick();
                    setPaper(opt.id);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {paper === "whatsapp" ? (
              <label className="mt-2 block rounded-[1.25rem] bg-white px-4 py-3 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10">
                <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                  WhatsApp number
                </span>
                <input
                  type="text"
                  inputMode="tel"
                  autoComplete="off"
                  data-testid="hospitality-pay-whatsapp-phone"
                  placeholder="17xxxxxx"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  className="mt-1 w-full bg-transparent text-[15px] font-semibold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 dark:text-white"
                />
                {!whatsappOk ? (
                  <span className="mt-1 block text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    Enter the guest WhatsApp number before tender.
                  </span>
                ) : null}
              </label>
            ) : null}
          </div>

          {error ? (
            <p className="rounded-2xl bg-rose-50 px-3 py-2.5 text-[12px] font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-200">
              {error}
            </p>
          ) : null}

          {stockShort ? (
            <div
              className="rounded-2xl bg-amber-50 px-3 py-2.5 ring-1 ring-amber-500/30 dark:bg-amber-950/40"
              data-testid="hospitality-stock-short"
            >
              <p className="text-[12px] font-semibold text-amber-900 dark:text-amber-100">
                Shelf count is lower than this sale.
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800 dark:text-amber-200">
                Settle anyway only with a manager PIN. The sale is flagged as oversold on the Bar Stock board until the
                next bar count.
              </p>
              <label className="mt-2 block rounded-xl bg-white px-3 py-2 dark:bg-slate-900">
                <span className="text-[9px] font-medium uppercase tracking-[0.12em] text-slate-500">
                  Manager PIN (stock override)
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  data-testid="hospitality-stock-override-pin"
                  value={stockPin}
                  onChange={(e) => setStockPin(e.target.value.replace(/\D/g, ""))}
                  className="mt-0.5 w-full bg-transparent text-[15px] font-semibold tracking-[0.3em] text-slate-900 outline-none dark:text-white"
                />
              </label>
            </div>
          ) : null}
        </div>

        <div className="shrink-0 grid grid-cols-[0.85fr_1.4fr] gap-2 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 dark:bg-slate-950">
          <button
            type="button"
            className="rounded-2xl py-3.5 text-[13px] font-semibold text-slate-600 ring-1 ring-slate-900/8 cursor-pointer dark:text-slate-300 dark:ring-white/10"
            onClick={onClose}
          >
            Back
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            data-testid="hospitality-pay-confirm"
            className="rounded-2xl bg-[color:var(--jewel-saffron)] py-3.5 text-[13px] font-semibold text-slate-950 transition-transform active:scale-[0.98] disabled:opacity-40 cursor-pointer"
            onClick={() => {
              playMechanicalClick();
              onConfirm(buildPayload());
            }}
          >
            {busy ? "Settling…" : `Tender · F10 · Nu ${payDueNu.toFixed(0)}`}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

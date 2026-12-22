/** Exact port of C:\GitHub\POS\components\hospitality\till-tender-modal.tsx + Hotel OS in-house stay picker */
import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { buildDynamicEmv } from "../../lib/hospitality/emv";
import { polePost, type PoleLine } from "../../lib/hospitality/pole";

function money(n: number) {
  return n.toLocaleString("en-BT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export type InHouseStayOption = {
  id: string;
  roomNumber: string;
  guestName: string;
  mealPlan?: string;
};

export function TillTenderModal({
  open,
  dueNu,
  mop,
  journal,
  pin,
  roomNo,
  selectedStayId,
  inHouseStays = [],
  roomCharge,
  emvStatic,
  shopName,
  lines = [],
  gstNu = 0,
  onMop,
  onJournal,
  onPin,
  onRoomNo,
  onSelectStay,
  onConfirm,
  onClose,
}: {
  open: boolean;
  dueNu: number;
  mop: "cash" | "qr" | "credit";
  journal: string;
  pin: string;
  roomNo: string;
  selectedStayId?: string | null;
  inHouseStays?: InHouseStayOption[];
  roomCharge?: boolean;
  emvStatic?: string;
  shopName?: string;
  lines?: PoleLine[];
  gstNu?: number;
  onMop: (m: "cash" | "qr" | "credit") => void;
  onJournal: (v: string) => void;
  onPin: (v: string) => void;
  onRoomNo: (v: string) => void;
  onSelectStay?: (stayId: string | null) => void;
  onConfirm: (override?: boolean) => void;
  onClose: () => void;
}) {
  const journalRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [splitWays, setSplitWays] = useState(1);
  const selectedStay = inHouseStays.find((s) => s.id === selectedStayId) ?? null;

  const qrPayload = useMemo(() => {
    if (mop !== "qr" || !(dueNu > 0)) return "";
    const base = (emvStatic || "").trim();
    if (!base) return "";
    try {
      return buildDynamicEmv(base, dueNu, String(Math.round(dueNu * 100)));
    } catch {
      return base;
    }
  }, [mop, dueNu, emvStatic]);

  useEffect(() => {
    if (!open || mop !== "qr") return;
    window.setTimeout(() => journalRef.current?.focus(), 0);
  }, [open, mop]);

  useEffect(() => {
    if (!open || mop !== "qr" || !qrPayload || !canvasRef.current) return;
    void QRCode.toCanvas(canvasRef.current, qrPayload, {
      width: 220,
      margin: 1,
      color: { dark: "#0b3d2e", light: "#ffffff" },
    });
  }, [open, mop, qrPayload]);

  useEffect(() => {
    if (!open) return;
    polePost({
      shop: shopName || "Restaurant",
      lines,
      total: dueNu,
      gst: gstNu,
      qr: mop === "qr" ? qrPayload : "",
      payNu: dueNu,
      tenderAt: Date.now(),
    });
  }, [open, mop, dueNu, qrPayload, shopName, lines, gstNu]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center"
      data-testid="hosp-tender-sheet"
      role="dialog"
      aria-label="Tender"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-[var(--line)] bg-[var(--paper)] p-4 text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs font-medium tracking-[0.14em] text-[var(--ink-mute)] uppercase">
          Settle
        </p>
        <p
          className="text-3xl font-semibold tabular-nums text-[var(--pine)]"
          data-testid="tender-due"
        >
          Nu {money(dueNu)}
        </p>

        <div className="mt-2 flex items-center justify-between gap-2 border-t border-b border-[var(--line)] py-2">
          <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--ink-mute)]">
            Split bill
          </span>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setSplitWays(n)}
                className={`h-8 w-8 cursor-pointer border text-xs font-semibold tabular-nums ${
                  splitWays === n
                    ? "border-[var(--pine)] bg-[var(--pine)] text-white"
                    : "border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]"
                }`}
              >
                {n === 1 ? "Full" : `÷${n}`}
              </button>
            ))}
          </div>
        </div>
        {splitWays > 1 ? (
          <p className="mt-1.5 text-xs font-medium text-[var(--pine)] tabular-nums">
            Each guest pays: <strong>Nu {money(dueNu / splitWays)}</strong> ({splitWays} ways)
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          {(
            [
              ["cash", "Cash"],
              ["qr", "mBoB / mPAY"],
              ...(roomCharge ? ([["credit", "Room"]] as const) : []),
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`hosp-btn h-11 text-sm ${mop === id ? "hosp-btn-saffron" : "hosp-btn-line"}`}
              data-testid={`hosp-tender-mop-${id}`}
              onClick={() => onMop(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {mop === "cash" ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {[100, 500, 1000, 2000, 5000].map((n) => (
              <button
                key={n}
                type="button"
                className="hosp-btn hosp-btn-line h-11 text-sm tabular-nums"
                data-testid={`cash-quick-${n}`}
                onClick={() => {
                  if (dueNu > 0 && dueNu <= n) onConfirm(false);
                }}
              >
                Nu {n}
              </button>
            ))}
          </div>
        ) : null}

        {mop === "qr" ? (
          <div className="mt-3 grid place-items-center gap-2" data-testid="hosp-pay-qr">
            {qrPayload ? (
              <canvas ref={canvasRef} className="border border-[var(--line)] bg-white p-2" />
            ) : (
              <p className="text-sm text-[var(--ink-mute)]">
                Property mBoB EMV QR not configured — enter journal reference after guest pays.
              </p>
            )}
            <label className="flex w-full items-center justify-between gap-2 text-sm">
              Journal
              <input
                ref={journalRef}
                aria-label="Journal number"
                data-testid="hosp-tender-journal"
                className="h-11 flex-1 border border-[var(--line)] bg-[var(--canvas)] px-2 text-[var(--ink)] outline-none focus:border-[var(--pine)]"
                value={journal}
                onChange={(e) => onJournal(e.target.value)}
              />
            </label>
          </div>
        ) : null}

        {mop === "credit" ? (
          <div className="mt-3 grid gap-2">
            {inHouseStays.length > 0 && onSelectStay ? (
              <label className="grid gap-1 text-sm">
                In-house room
                <select
                  aria-label="In-house room"
                  className="h-11 w-full border border-[var(--line)] bg-[var(--canvas)] px-2 text-[var(--ink)] outline-none focus:border-[var(--pine)]"
                  value={selectedStayId ?? ""}
                  onChange={(e) => {
                    const id = e.target.value || null;
                    onSelectStay(id);
                    const stay = inHouseStays.find((s) => s.id === id);
                    if (stay) onRoomNo(stay.roomNumber);
                  }}
                >
                  <option value="">Select checked-in room…</option>
                  {inHouseStays.map((s) => (
                    <option key={s.id} value={s.id}>
                      Rm {s.roomNumber} · {s.guestName}
                      {s.mealPlan ? ` · ${s.mealPlan}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {selectedStay?.mealPlan && ["CP", "MAP", "AP"].includes(selectedStay.mealPlan.toUpperCase()) ? (
              <p className="border border-[var(--saffron)] bg-[var(--saffron-wash)] px-2.5 py-1.5 text-xs text-[var(--saffron-ink)]">
                Meal plan <strong>{selectedStay.mealPlan.toUpperCase()}</strong> active — confirm this bill isn&apos;t an included meal before charging the room.
              </p>
            ) : null}
            <label className="flex items-center justify-between gap-2 text-sm">
              Room
              <input
                aria-label="Room number"
                className="h-11 w-28 border border-[var(--line)] bg-[var(--canvas)] px-2 text-[var(--ink)] outline-none focus:border-[var(--pine)]"
                value={roomNo}
                onChange={(e) => onRoomNo(e.target.value)}
              />
            </label>
          </div>
        ) : null}

        <label className="mt-3 flex items-center justify-between gap-2 text-sm">
          Manager PIN (override)
          <input
            aria-label="Manager PIN"
            type="password"
            inputMode="numeric"
            className="h-11 w-28 border border-[var(--line)] bg-[var(--canvas)] px-2 text-[var(--ink)] outline-none focus:border-[var(--pine)]"
            value={pin}
            onChange={(e) => onPin(e.target.value)}
          />
        </label>

        <div className="mt-4 flex gap-2">
          <button type="button" className="hosp-btn hosp-btn-line h-12 flex-1" onClick={onClose}>
            Esc
          </button>
          <button
            type="button"
            className="hosp-btn hosp-btn-saffron h-12 flex-1"
            data-testid="hosp-tender-confirm"
            onClick={() => onConfirm(Boolean(pin.trim()))}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

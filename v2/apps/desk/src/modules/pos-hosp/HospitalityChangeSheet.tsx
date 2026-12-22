/**
 * Change/Replace dish after order — in-sheet panel (not nested Radix Dialog).
 * No Owner PIN. Fired lines: kitchen gets a CHANGE slip from the API.
 */
import { useMemo, useState } from "react";
import { ArrowRightLeft, X } from "lucide-react";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";
import type { FloorMenuDto } from "../../lib/pos-hosp/hospitality-client";

export type ChangeTarget = {
  lineId: string;
  name: string;
  qty: number;
  fired: boolean;
  priceNu: number;
};

type Props = {
  open: boolean;
  target: ChangeTarget | null;
  menu: FloorMenuDto[];
  tableLabel: string;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (input: { menuItemId: string; qty: number }) => void;
};

export function HospitalityChangeSheet({
  open,
  target,
  menu,
  tableLabel,
  busy,
  error,
  onClose,
  onConfirm,
}: Props) {
  const [pickId, setPickId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [q, setQ] = useState("");

  const sentToKitchen = Boolean(target?.fired);
  const picked = menu.find((m) => m.id === pickId) || null;
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const base = menu.filter((m) => m.available && m.id);
    if (!needle) return base.slice(0, 40);
    return base
      .filter(
        (m) =>
          m.name.toLowerCase().includes(needle) ||
          (m.category || "").toLowerCase().includes(needle),
      )
      .slice(0, 40);
  }, [menu, q]);

  function resetAndClose() {
    setPickId(null);
    setQ("");
    onClose();
  }

  if (!open || !target) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      data-testid="hospitality-change-sheet"
      data-overlay
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/40 cursor-pointer"
        aria-label="Dismiss"
        onClick={resetAndClose}
      />
      <div className="relative z-10 flex max-h-[min(90dvh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-t-[1.75rem] bg-[#fafaf9] shadow-[0_-24px_60px_rgba(15,23,42,0.22)] dark:bg-slate-950">
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-slate-300/90 dark:bg-slate-600" />
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">
              Change · Table {tableLabel || "—"}
            </p>
            <h2 className="font-display mt-1 flex items-center gap-2 text-[1.35rem] font-semibold leading-tight text-slate-900 dark:text-white">
              <ArrowRightLeft className="h-5 w-5 shrink-0 text-[color:var(--jewel-saffron)]" />
              <span className="truncate">{target.name}</span>
            </h2>
            <p className="mt-1 text-[12px] text-slate-400">
              {sentToKitchen
                ? "Already sent to kitchen — CHANGE ticket prints"
                : "Not sent yet — swap freely"}
            </p>
          </div>
          <button
            type="button"
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
            onClick={resetAndClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4">
          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
              Find dish
            </span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[14px] outline-none focus:border-[color:var(--jewel-pine)] dark:border-white/10 dark:bg-slate-900"
              placeholder="Chicken chowmein…"
              data-testid="hospitality-change-find"
            />
          </label>

          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl bg-white p-1 ring-1 ring-slate-100 dark:bg-slate-900 dark:ring-white/10">
            {filtered.map((m) => {
              const on = pickId === m.id;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left cursor-pointer ${
                      on
                        ? "bg-[color:var(--jewel-pine)] text-white"
                        : "hover:bg-slate-50 dark:hover:bg-white/5"
                    }`}
                    onClick={() => {
                      playMechanicalClick();
                      setPickId(m.id);
                      setQty(target.qty);
                    }}
                  >
                    <span className="min-w-0 truncate text-[13px] font-medium">{m.name}</span>
                    <span
                      className={`shrink-0 font-mono text-[11px] tabular-nums ${on ? "opacity-80" : "text-slate-400"}`}
                    >
                      Nu {m.priceNu.toFixed(0)}
                    </span>
                  </button>
                </li>
              );
            })}
            {!filtered.length ? (
              <li className="px-3 py-4 text-center text-[12px] text-slate-400">No dishes match</li>
            ) : null}
          </ul>

          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Qty</span>
            <input
              inputMode="numeric"
              value={String(qty)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/[^\d.]/g, ""));
                setQty(Number.isFinite(n) && n > 0 ? n : 1);
              }}
              className="mt-1 w-24 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-[14px] tabular-nums outline-none dark:border-white/10 dark:bg-slate-900"
              data-testid="hospitality-change-qty"
            />
          </label>

          {error ? (
            <p className="text-[12px] font-medium text-rose-600" data-testid="hospitality-change-err">
              {error}
            </p>
          ) : null}
        </div>

        <div className="shrink-0 border-t border-slate-100 px-5 py-4 dark:border-white/10">
          <button
            type="button"
            disabled={busy || !picked}
            data-testid="hospitality-change-confirm"
            className="w-full rounded-2xl bg-[color:var(--jewel-saffron)] py-3.5 text-[14px] font-semibold text-slate-950 disabled:opacity-40 cursor-pointer"
            onClick={() => {
              if (!picked) return;
              playMechanicalClick();
              onConfirm({ menuItemId: picked.id, qty });
            }}
          >
            {busy
              ? "Saving…"
              : picked
                ? `Change to ${picked.name}`
                : "Pick a dish"}
          </button>
        </div>
      </div>
    </div>
  );
}

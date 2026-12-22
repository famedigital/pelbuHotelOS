/**
 * Void a fired dish — Owner PIN only (cancel, not Change menu).
 * In-sheet panel (not nested Radix Dialog).
 */
import { useState } from "react";
import { Ban, X } from "lucide-react";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";

export type VoidTarget = {
  lineId: string;
  name: string;
  qty: number;
};

type Props = {
  open: boolean;
  target: VoidTarget | null;
  tableLabel: string;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (ownerPin: string) => void;
};

export function HospitalityVoidSheet({
  open,
  target,
  tableLabel,
  busy,
  error,
  onClose,
  onConfirm,
}: Props) {
  const [pin, setPin] = useState("");

  function resetAndClose() {
    setPin("");
    onClose();
  }

  if (!open || !target) return null;

  const canSubmit = pin.trim().length >= 4 && !busy;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      data-testid="hospitality-void-sheet"
      data-overlay
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/40 cursor-pointer"
        aria-label="Dismiss"
        onClick={resetAndClose}
      />
      <div className="relative z-10 flex w-full max-w-lg flex-col overflow-hidden rounded-t-[1.75rem] bg-[#fafaf9] shadow-[0_-24px_60px_rgba(15,23,42,0.22)] dark:bg-slate-950">
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-slate-300/90 dark:bg-slate-600" />
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-rose-500">
              Void · Cancel · Table {tableLabel || "—"}
            </p>
            <h2 className="font-display mt-1 flex items-center gap-2 text-[1.35rem] font-semibold leading-tight text-slate-900 dark:text-white">
              <Ban className="h-5 w-5 shrink-0 text-rose-600" />
              <span className="truncate">{target.name}</span>
            </h2>
            <p className="mt-1 text-[12px] text-slate-400">
              ×{target.qty} · Already sent — Owner PIN voids kitchen ticket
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

        <div className="space-y-3 px-5 pb-6">
          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
              Owner PIN
            </span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSubmit) {
                  e.preventDefault();
                  playMechanicalClick();
                  onConfirm(pin.trim());
                }
              }}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-[16px] tracking-[0.2em] outline-none focus:border-rose-500 dark:border-white/10 dark:bg-slate-900"
              placeholder="••••"
              data-testid="hospitality-void-pin"
              autoFocus
            />
          </label>
          {error ? (
            <p className="text-[12px] font-medium text-rose-600" data-testid="hospitality-void-err">
              {error}
            </p>
          ) : null}
          <button
            type="button"
            disabled={!canSubmit}
            data-testid="hospitality-void-confirm"
            className="w-full rounded-xl bg-rose-700 py-3 text-[14px] font-semibold text-white disabled:opacity-35 cursor-pointer"
            onClick={() => {
              playMechanicalClick();
              onConfirm(pin.trim());
            }}
          >
            {busy ? "Voiding…" : "Void · Cancel dish"}
          </button>
        </div>
      </div>
    </div>
  );
}

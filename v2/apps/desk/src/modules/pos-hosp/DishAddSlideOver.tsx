/**
 * Dish add slide-over — qty + prep note + primary Add.
 * Fixed sheet (not nested Radix Dialog).
 * Enter confirms · ↑↓ change qty (grocery Alt+L loop).
 */
import { useEffect } from "react";
import { Minus, Plus, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";

type Props = {
  open: boolean;
  dishName: string;
  priceNu: number;
  station?: string;
  tableLabel: string;
  qty: number;
  note: string;
  busy?: boolean;
  onQty: (qty: number) => void;
  onNote: (note: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

const CHIPS = [
  "Least spicy",
  "Less spicy",
  "Extra spicy",
  "More gravy",
  "Less gravy",
  "No onion",
  "Extra chili",
  "Less oil",
  "Allergy",
  "Pack",
];

export function DishAddSlideOver({
  open,
  dishName,
  priceNu,
  station,
  tableLabel,
  qty,
  note,
  busy,
  onQty,
  onNote,
  onConfirm,
  onCancel,
}: Props) {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open || busy) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        playMechanicalClick();
        onConfirm();
        return;
      }
      if (e.key === "ArrowUp" || e.key === "+") {
        e.preventDefault();
        e.stopPropagation();
        onQty(Math.min(99, qty + 1));
        return;
      }
      if (e.key === "ArrowDown" || e.key === "-") {
        e.preventDefault();
        e.stopPropagation();
        onQty(Math.max(1, qty - 1));
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, busy, qty, onQty, onConfirm, onCancel]);

  if (!open) return null;

  const lineNu = priceNu * Math.max(1, qty);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      data-testid="dish-add-slideover"
      data-overlay
    >
      <motion.button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label="Dismiss"
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        onClick={onCancel}
      />
      <motion.div
        className="relative z-10 flex max-h-[min(86dvh,680px)] w-full max-w-lg flex-col overflow-hidden rounded-t-[1.75rem] bg-[#fafaf9] shadow-[0_-24px_60px_rgba(15,23,42,0.22)] dark:bg-slate-950"
        initial={reduce ? false : { y: 48 }}
        animate={{ y: 0 }}
        transition={
          reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36, mass: 0.8 }
        }
      >
        <div className="mx-auto mt-3 h-1 w-10 shrink-0 rounded-full bg-slate-300/90 dark:bg-slate-600" />

        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">
              Table {tableLabel || "—"}
            </p>
            <h2 className="font-display mt-1 text-[1.65rem] font-semibold leading-tight tracking-tight text-slate-900 dark:text-white">
              {dishName}
            </h2>
            <p className="mt-1.5 font-mono text-[13px] tabular-nums text-slate-400">
              Nu {priceNu.toFixed(0)}
              {station ? ` · ${station}` : ""}
            </p>
          </div>
          <button
            type="button"
            className="rounded-full bg-white p-2.5 text-slate-500 shadow-sm ring-1 ring-slate-900/5 cursor-pointer dark:bg-slate-900 dark:ring-white/10"
            aria-label="Close"
            onClick={onCancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-2">
          <div>
            <p className="mb-2.5 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
              Quantity
            </p>
            <div className="flex items-center justify-between rounded-[1.25rem] bg-white px-2 py-2 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10">
              <button
                type="button"
                className="flex h-12 w-12 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer dark:text-slate-200 dark:hover:bg-slate-800"
                onClick={() => {
                  playMechanicalClick();
                  onQty(Math.max(1, qty - 1));
                }}
              >
                <Minus className="h-5 w-5" strokeWidth={1.75} />
              </button>
              <span className="font-display text-4xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {qty}
              </span>
              <button
                type="button"
                className="flex h-12 w-12 items-center justify-center rounded-xl bg-[color:var(--jewel-pine)] text-white cursor-pointer"
                onClick={() => {
                  playMechanicalClick();
                  onQty(Math.min(99, qty + 1));
                }}
              >
                <Plus className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div>
            <p className="mb-2.5 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
              Prep note
            </p>
            <div className="flex flex-wrap gap-2">
              {CHIPS.map((chip) => {
                const on = note.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    className={`rounded-full px-3.5 py-2 text-[12px] font-medium transition-colors cursor-pointer ${
                      on
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "bg-white text-slate-600 ring-1 ring-slate-900/8 dark:bg-slate-900 dark:text-slate-300 dark:ring-white/10"
                    }`}
                    onClick={() => {
                      playMechanicalClick();
                      if (on) onNote(note.replace(chip, "").replace(/\s{2,}/g, " ").trim());
                      else onNote(note ? `${note} · ${chip}` : chip);
                    }}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
            <input
              className="mt-3 w-full rounded-2xl border-0 bg-white px-4 py-3.5 text-sm text-slate-900 shadow-sm ring-1 ring-slate-900/5 outline-none placeholder:text-slate-300 focus:ring-2 focus:ring-[color:var(--jewel-pine)]/30 dark:bg-slate-900 dark:text-white dark:ring-white/10 dark:placeholder:text-slate-600"
              value={note}
              onChange={(e) => onNote(e.target.value.slice(0, 120))}
              placeholder="Custom note (optional)"
            />
          </div>
        </div>

        <div className="shrink-0 space-y-3 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 dark:bg-slate-950">
          <div className="flex items-baseline justify-between px-1">
            <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">Line</span>
            <span className="font-display text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
              Nu {lineNu.toFixed(0)}
            </span>
          </div>
          <div className="grid grid-cols-[0.9fr_1.4fr] gap-2">
            <button
              type="button"
              className="rounded-2xl py-3.5 text-[13px] font-semibold text-slate-600 ring-1 ring-slate-900/8 transition-transform active:scale-[0.98] cursor-pointer dark:text-slate-300 dark:ring-white/10"
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              data-testid="dish-add-confirm"
              className="rounded-2xl bg-[color:var(--jewel-pine)] py-3.5 text-[13px] font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              onClick={() => {
                playMechanicalClick();
                onConfirm();
              }}
            >
              {busy ? "Adding…" : `Add ×${qty}`}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

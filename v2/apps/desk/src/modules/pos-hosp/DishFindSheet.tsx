/**
 * Hospitality Alt+L — menu find sidebar (grocery ProductFindSheet parity).
 */
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";
import type { FloorMenuDto } from "../../lib/pos-hosp/hospitality-client";
import { themeForCategory } from "./menu-category-theme";

type Props = {
  open: boolean;
  dishes: FloorMenuDto[];
  onPick: (d: FloorMenuDto) => void;
  onClose: () => void;
};

export function DishFindSheet({ open, dishes, onPick, onClose }: Props) {
  const [q, setQ] = useState("");
  const [ix, setIx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return dishes;
    return dishes.filter(
      (d) =>
        d.name.toLowerCase().includes(needle) ||
        d.nameDz.toLowerCase().includes(needle) ||
        (d.category || "").toLowerCase().includes(needle),
    );
  }, [q, dishes]);

  const scrollIxIntoView = useEffectEvent((i: number) => {
    const el = rowRefs.current.get(i);
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  useEffect(() => {
    if (open) {
      setQ("");
      setIx(0);
      queueMicrotask(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    scrollIxIntoView(ix);
  }, [open, ix, rows.length, scrollIxIntoView]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[400] flex justify-end bg-black/40"
      data-testid="dish-find-sheet"
      data-overlay
    >
      <button
        type="button"
        className="flex-1"
        aria-label="Close menu"
        data-testid="dish-find-scrim"
        onClick={() => {
          playMechanicalClick();
          onClose();
        }}
      />
      <aside
        className="relative z-[401] flex h-full w-full max-w-xl flex-col rounded-none rounded-l-2xl bg-[#fafaf9] p-4 shadow-[-12px_0_40px_rgba(15,23,42,0.18)] dark:bg-slate-950"
        role="dialog"
        aria-modal="true"
        aria-label="Find dish"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Menu
            <span className="ml-2 text-sm font-normal tabular-nums text-slate-400">
              {rows.length}/{dishes.length}
            </span>
          </h2>
          <button
            type="button"
            className="rounded-xl bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white cursor-pointer dark:bg-white dark:text-slate-900"
            data-testid="dish-find-close"
            onClick={() => {
              playMechanicalClick();
              onClose();
            }}
          >
            Esc
          </button>
        </div>
        <input
          ref={inputRef}
          className="w-full rounded-2xl border-0 bg-white px-4 py-3 text-sm text-slate-900 outline-none ring-1 ring-slate-900/8 placeholder:text-slate-400 focus:ring-2 focus:ring-[color:var(--jewel-pine)]/30 dark:bg-slate-900 dark:text-white dark:ring-white/10"
          data-testid="hospitality-menu-find"
          placeholder="Alt+L · find dish"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              e.stopPropagation();
              setIx((i) => Math.min(Math.max(0, rows.length - 1), i + 1));
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              setIx((i) => Math.max(0, i - 1));
              return;
            }
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              const row = rows[ix] ?? rows[0];
              if (!row) return;
              playMechanicalClick();
              onPick(row);
            }
          }}
        />
        <ul
          ref={listRef}
          className="mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto"
          data-testid="dish-find-list"
        >
          {rows.map((d, i) => {
            const theme = themeForCategory(d.category);
            return (
              <li key={d.id}>
                <button
                  type="button"
                  ref={(el) => {
                    if (el) rowRefs.current.set(i, el);
                    else rowRefs.current.delete(i);
                  }}
                  data-active={i === ix ? "true" : undefined}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm cursor-pointer ${
                    i === ix
                      ? "bg-[color:var(--jewel-pine)]/15 ring-1 ring-[color:var(--jewel-pine)]/25"
                      : "hover:bg-white dark:hover:bg-slate-900"
                  }`}
                  onMouseEnter={() => setIx(i)}
                  onClick={() => {
                    playMechanicalClick();
                    onPick(d);
                    onClose();
                  }}
                >
                  <span className="min-w-0">
                    <span
                      className={`block text-[10px] font-semibold uppercase tracking-[0.1em] opacity-60 ${theme.ink}`}
                    >
                      {d.category || theme.label}
                    </span>
                    <span className="block font-semibold text-slate-900 dark:text-white">
                      {d.name}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    {d.station === "bar" ? (
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-400">
                        Bar
                      </span>
                    ) : null}
                    <span className="font-mono text-[13px] font-semibold tabular-nums text-[color:var(--jewel-pine)]">
                      Nu {d.priceNu.toFixed(0)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {!rows.length ? (
            <li className="px-3 py-10 text-center text-sm text-slate-400">
              No dishes match
              <a
                href="/menu?library=1"
                target="_blank"
                rel="noopener"
                className="mt-3 block font-semibold text-[color:var(--jewel-pine)] underline-offset-2 hover:underline"
              >
                Add it from the menu library or create your own ↗
              </a>
            </li>
          ) : null}
        </ul>
      </aside>
    </div>,
    document.body,
  );
}

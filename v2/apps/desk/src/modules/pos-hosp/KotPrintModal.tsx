import { useEffect, useMemo } from "react";
import { printHtml } from "../../lib/pos-hosp/print-html";
import {
  buildKotTicketHtml,
  type KotStation,
  type KotTicketInput,
} from "../../lib/pos-hosp/kot-ticket";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";

type Props = {
  open: boolean;
  ticket: KotTicketInput | null;
  onClose: () => void;
  autoPrint?: boolean;
};

const STATIONS: KotStation[] = ["kitchen", "bar", "beverage", "bakery"];

export function KotPrintModal({ open, ticket, onClose, autoPrint = false }: Props) {
  const html = useMemo(() => {
    if (!ticket) return "";
    return buildKotTicketHtml(ticket);
  }, [ticket]);

  useEffect(() => {
    if (!open || !autoPrint || !html) return;
    const t = window.setTimeout(() => {
      printHtml(html, `KOT ${ticket?.tableLabel || ""}`);
    }, 80);
    return () => window.clearTimeout(t);
  }, [open, autoPrint, html, ticket?.tableLabel]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        playMechanicalClick();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open || !ticket) return null;

  const source =
    ticket.orderSource === "qr"
      ? "QR order"
      : ticket.orderSource === "takeaway"
        ? "Takeaway"
        : ticket.orderSource === "delivery"
          ? "Delivery"
          : ticket.orderSource === "walk-in"
            ? "Walk-in"
            : "Counter";

  return (
    <div
      className="fixed inset-0 z-[450] flex items-center justify-center bg-black/40 p-4"
      data-testid="kot-print"
      data-overlay
    >
      <div
        className="relative w-full max-w-md max-h-[90vh] overflow-auto rounded-2xl bg-[#fafaf9] p-4 shadow-xl ring-1 ring-slate-900/10 dark:bg-slate-950 dark:ring-white/10"
        role="dialog"
        aria-modal="true"
        aria-label="Kitchen ticket"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              {ticket.shopName || "Restaurant"} · Thermal
            </p>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {(() => {
                const raw = String(ticket.tableLabel || "")
                  .replace(/^table\s*/i, "")
                  .replace(/^counter$/i, "")
                  .trim();
                if (!raw || /^counter$/i.test(raw)) return "TABLE ?";
                if (/^\d+$/.test(raw)) return `TABLE ${raw.padStart(2, "0").slice(-2)}`;
                return `TABLE ${raw.toUpperCase()}`;
              })()}
            </h2>
            <p className="mt-0.5 text-[12px] font-semibold text-slate-500">{source}</p>
          </div>
          <button
            type="button"
            className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer dark:bg-white dark:text-slate-900"
            onClick={() => {
              playMechanicalClick();
              onClose();
            }}
          >
            Esc
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1">
          {STATIONS.map((s) => (
            <span
              key={s}
              className={
                s === ticket.station
                  ? "rounded bg-[color:var(--jewel-pine)] px-2 py-0.5 text-[10px] font-bold uppercase text-white"
                  : "rounded border border-slate-200 px-2 py-0.5 text-[10px] uppercase text-slate-400 dark:border-white/10"
              }
            >
              {s}
            </span>
          ))}
        </div>

        <iframe
          title="KOT preview"
          className="mt-3 h-80 w-full rounded-xl border border-slate-200 bg-white dark:border-white/10"
          srcDoc={html}
        />

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="flex-1 rounded-xl bg-[color:var(--jewel-pine)] py-2.5 text-sm font-semibold text-white cursor-pointer"
            onClick={() => {
              playMechanicalClick();
              printHtml(html, `KOT Table ${ticket.tableLabel}`);
            }}
          >
            Print again
          </button>
          <button
            type="button"
            className="flex-1 rounded-xl py-2.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-900/10 cursor-pointer dark:text-slate-300 dark:ring-white/10"
            onClick={() => {
              playMechanicalClick();
              onClose();
            }}
          >
            Close · Esc
          </button>
        </div>
      </div>
    </div>
  );
}

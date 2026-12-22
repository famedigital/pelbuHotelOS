/**
 * Floor table details — opened from live status chips or a floor tile.
 */
import { X } from "lucide-react";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";
import {
  TABLE_STAGE_LABEL,
  TABLE_STAGE_TONE,
  type TableStage,
} from "../../lib/pos-hosp/table-stage";
import type { AmbientTable } from "./AmbientTableStrip";

type Props = {
  open: boolean;
  title: string;
  tables: AmbientTable[];
  onClose: () => void;
  onSelect: (id: string) => void;
  onClear?: (tableId: string, checkId: string) => void;
};

function stageOf(t: AmbientTable): TableStage {
  return (
    t.stage ||
    (t.badge === "pending_qr"
      ? "qr"
      : t.badge === "bill_requested"
        ? "bill"
        : t.badge === "occupied"
          ? "seated"
          : "free")
  );
}

function formatElapsed(sec?: number): string | null {
  if (sec == null || sec <= 0) return null;
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function FloorTableDetailModal({
  open,
  title,
  tables,
  onClose,
  onSelect,
  onClear,
}: Props) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[380] flex items-end justify-center sm:items-center"
      data-testid="floor-table-detail-modal"
      data-overlay
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label="Close"
        onClick={() => {
          playMechanicalClick();
          onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex h-[min(88dvh,720px)] max-h-[min(88dvh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-[#fafaf9] shadow-xl sm:h-auto sm:max-h-[min(88dvh,720px)] sm:rounded-2xl dark:bg-slate-950"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-white/10">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Floor detail
            </p>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer dark:bg-white dark:text-slate-900"
            onClick={() => {
              playMechanicalClick();
              onClose();
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y p-3">
          {!tables.length ? (
            <p className="px-2 py-10 text-center text-sm text-slate-400">No tables in this status</p>
          ) : (
            <ul className="space-y-2">
              {tables.map((t) => {
                const stage = stageOf(t);
                const tone = TABLE_STAGE_TONE[stage];
                const dishes = t.dishes ?? [];
                const extra = Math.max(0, (t.dishCount ?? dishes.length) - dishes.length);
                const elapsed = formatElapsed(t.elapsedSec);
                return (
                  <li
                    key={t.id}
                    className={`rounded-2xl p-3 ring-1 ${tone.fill} ${tone.ink} ${tone.ring}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-display text-xl font-semibold leading-none">
                          Table {t.label}
                        </p>
                        <p className="mt-1 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] opacity-70">
                          <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                          {TABLE_STAGE_LABEL[stage]}
                          {elapsed ? ` · ${elapsed}` : ""}
                          {t.covers ? ` · ${t.covers}p` : ""}
                        </p>
                      </div>
                      <p className="font-mono text-sm font-semibold tabular-nums">
                        {t.totalNu != null ? `Nu ${t.totalNu.toLocaleString("en-BT")}` : "—"}
                      </p>
                    </div>
                    {dishes.length ? (
                      <ul className="mt-2 space-y-0.5 text-[12px] opacity-80">
                        {dishes.map((d, i) => (
                          <li key={`${t.id}-d-${i}`} className="truncate">
                            <span className="opacity-55">{d.qty}×</span> {d.name}
                          </li>
                        ))}
                        {extra > 0 ? <li className="opacity-50">+{extra} more</li> : null}
                      </ul>
                    ) : (
                      <p className="mt-2 text-[12px] opacity-50">No dishes yet</p>
                    )}
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        className="flex-1 rounded-xl bg-slate-900 py-2 text-[12px] font-semibold text-white cursor-pointer dark:bg-white dark:text-slate-900"
                        onClick={() => {
                          playMechanicalClick();
                          onSelect(t.id);
                          onClose();
                        }}
                      >
                        Open ticket
                      </button>
                      {t.canClear && t.checkId && onClear ? (
                        <button
                          type="button"
                          className="rounded-xl bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700 ring-1 ring-rose-200/80 cursor-pointer"
                          onClick={() => {
                            playMechanicalClick();
                            onClear(t.id, t.checkId!);
                            onClose();
                          }}
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

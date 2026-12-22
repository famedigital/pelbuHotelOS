import { useMemo, useState } from "react";
import type { AmbientTable } from "./AmbientTableStrip";
import { FloorLiveStatsBar, type FloorStatFilter } from "./FloorLiveStatsBar";
import type { FloorLiveStats } from "../../lib/pos-hosp/floor-live-stats";
import {
  TABLE_STAGE_LABEL,
  TABLE_STAGE_TONE,
  type TableStage,
} from "../../lib/pos-hosp/table-stage";
import {
  compareTableLabels,
  normalizeTableArea,
  sortByTableLabel,
} from "../../lib/pos-hosp/table-label-sort";
import { playMechanicalClick } from "../../lib/pos-hosp/mechanical-click";

type Props = {
  /** Live tables only (orders / QR / bill). */
  tables: AmbientTable[];
  /** Free tables for Seat picker — omitted when empty. */
  seatTables?: AmbientTable[];
  stats?: FloorLiveStats | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  /** Open compact tile → details modal (dishes live here, not on the tile). */
  onOpenDetail?: (tableId: string) => void;
  onStatFilter?: (filter: FloorStatFilter) => void;
  onClear?: (tableId: string, checkId: string) => void;
  onWalkIn: () => void;
  onTakeaway: () => void;
  onDelivery: () => void;
  /** Cashier / floor staff — hide Nu sales totals on tiles and stats. */
  hideAmounts?: boolean;
};

function formatElapsed(sec?: number): string | null {
  if (sec == null || sec <= 0) return null;
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatNu(n: number): string {
  return n.toLocaleString("en-BT", { maximumFractionDigits: 0 });
}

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

/** Compact status tile — Nu + stage in header; no dish list (modal holds detail). */
function TableTile({
  t,
  active,
  onSelect,
  onOpenDetail,
  onClear,
  hideAmounts = false,
}: {
  t: AmbientTable;
  active: boolean;
  onSelect: (id: string) => void;
  onOpenDetail?: (id: string) => void;
  onClear?: (tableId: string, checkId: string) => void;
  hideAmounts?: boolean;
}) {
  const stage = stageOf(t);
  const tone = TABLE_STAGE_TONE[stage];
  const seated = stage !== "free";
  const pax = t.covers ?? 0;
  const elapsed = formatElapsed(t.elapsedSec);
  const showClear = Boolean(t.canClear && t.checkId && onClear);
  const blinking = (t.alertUntil ?? 0) > Date.now();
  const round = t.shape !== "rect";
  const dishHint =
    (t.dishCount ?? 0) > 0
      ? `${t.dishCount} dish${(t.dishCount ?? 0) === 1 ? "" : "es"}`
      : seated
        ? "No dishes"
        : "Open";

  return (
    <button
      type="button"
      onClick={() => {
        if (onOpenDetail) onOpenDetail(t.id);
        else onSelect(t.id);
      }}
      data-pressed={active ? "true" : undefined}
      data-stage={stage}
      data-testid={`floor-table-${t.id}`}
      className={`relative flex h-full min-h-[5.25rem] w-full flex-col justify-between overflow-hidden p-2.5 text-left transition-[transform,background-color,box-shadow,ring-color] duration-150 active:scale-[0.985] cursor-pointer ring-2 ${
        round ? "rounded-2xl" : "rounded-xl"
      } ${tone.fill} ${tone.ink} ${
        active
          ? "shadow-[0_10px_28px_rgba(15,61,46,0.22)] ring-[color:var(--jewel-pine)] ring-offset-2 ring-offset-white dark:ring-offset-slate-950"
          : tone.ring
      } ${
        blinking
          ? "animate-pulse ring-[color:var(--jewel-saffron)] ring-offset-2 shadow-[0_0_0_4px_rgba(232,145,42,0.35),0_12px_28px_rgba(232,145,42,0.45)] scale-[1.02]"
          : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-display text-[1.35rem] font-semibold leading-none tracking-tight">
          {t.label}
        </span>
        <span className="shrink-0 text-right">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] opacity-70">
            <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
            {TABLE_STAGE_LABEL[stage]}
          </span>
          {seated && !hideAmounts && t.totalNu != null ? (
            <span className="mt-0.5 block font-mono text-[13px] font-semibold tabular-nums">
              Nu {formatNu(t.totalNu)}
            </span>
          ) : null}
        </span>
      </div>

      <div className="mt-2 flex items-end justify-between gap-2 text-[11px] opacity-70">
        <span className="truncate">
          {dishHint}
          {pax > 0 ? ` · ${pax}p` : ""}
          {elapsed ? ` · ${elapsed}` : ""}
        </span>
        {showClear ? (
          <span
            role="button"
            tabIndex={0}
            className="shrink-0 font-semibold uppercase tracking-wide underline decoration-current/40"
            onClick={(e) => {
              e.stopPropagation();
              if (t.checkId) onClear?.(t.id, t.checkId);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && t.checkId) onClear?.(t.id, t.checkId);
            }}
          >
            Clear
          </span>
        ) : stage === "qr" ? (
          <span className="shrink-0 rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-violet-700">
            QR {t.pendingCount}
          </span>
        ) : null}
      </div>
    </button>
  );
}

/**
 * Floor board — general live stats + compact table tiles (detail via modal).
 */
export function FloorTableBoard({
  tables,
  seatTables = [],
  stats = null,
  activeId,
  onSelect,
  onOpenDetail,
  onStatFilter,
  onClear,
  onWalkIn,
  onTakeaway,
  onDelivery,
  hideAmounts = false,
}: Props) {
  // Absolute floor only when every live table has coords — partial layouts overlap randomly.
  const designed =
    tables.length > 0 && tables.every((t) => t.layoutX != null && t.layoutY != null);
  const [areaFilter, setAreaFilter] = useState<string>("all");

  const seatAreas = useMemo(() => {
    const set = new Set<string>();
    for (const t of seatTables) set.add(normalizeTableArea(t.area));
    for (const t of tables) set.add(normalizeTableArea(t.area));
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [seatTables, tables]);

  const orderedSeat = useMemo(() => {
    const sorted = sortByTableLabel(seatTables, (t) => t.label);
    if (areaFilter === "all") return sorted;
    return sorted.filter((t) => normalizeTableArea(t.area) === areaFilter);
  }, [seatTables, areaFilter]);

  const seatByArea = useMemo(() => {
    const map = new Map<string, AmbientTable[]>();
    for (const t of orderedSeat) {
      const area = normalizeTableArea(t.area);
      const list = map.get(area) ?? [];
      list.push(t);
      map.set(area, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  }, [orderedSeat]);

  const orderedLive = useMemo(
    () =>
      [...tables].sort((a, b) => {
        const areaCmp = normalizeTableArea(a.area).localeCompare(
          normalizeTableArea(b.area),
          undefined,
          { sensitivity: "base" },
        );
        if (areaCmp !== 0) return areaCmp;
        return compareTableLabels(a.label, b.label);
      }),
    [tables],
  );

  const showAreaChips = seatAreas.length > 1;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5" data-testid="floor-table-board">
      {stats ? (
        <div className="shrink-0">
          <FloorLiveStatsBar
            stats={stats}
            onOpenFilter={onStatFilter}
            hideAmounts={hideAmounts}
          />
        </div>
      ) : null}

      {/* Seat + tiles scroll; channel bar stays pinned */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y">
        {seatTables.length ? (
          <div className="shrink-0" data-testid="floor-seat-picker">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Seat · free tables
            </p>
            {showAreaChips ? (
              <div className="mb-2 flex flex-wrap gap-1" data-testid="floor-area-chips">
                <button
                  type="button"
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    areaFilter === "all"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-300"
                  }`}
                  onClick={() => {
                    playMechanicalClick();
                    setAreaFilter("all");
                  }}
                >
                  All
                </button>
                {seatAreas.map((area) => (
                  <button
                    key={area}
                    type="button"
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      areaFilter === area
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                    onClick={() => {
                      playMechanicalClick();
                      setAreaFilter(area);
                    }}
                  >
                    {area}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="space-y-2.5">
              {seatByArea.map(([area, rows]) => (
                <div key={area}>
                  {showAreaChips || seatByArea.length > 1 ? (
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                      {area}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5">
                    {rows.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSelect(t.id)}
                        className={`rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 transition-transform active:scale-[0.98] cursor-pointer ${
                          activeId === t.id
                            ? "bg-[color:var(--jewel-pine)] text-white ring-[color:var(--jewel-pine)]"
                            : "bg-white text-slate-600 ring-slate-900/8 dark:bg-slate-900 dark:text-slate-300 dark:ring-white/10"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {!tables.length ? (
          <div className="mt-2 flex min-h-[8rem] flex-1 items-center justify-center rounded-2xl bg-slate-50 text-sm text-slate-400 ring-1 ring-slate-900/5 dark:bg-slate-900/40 dark:ring-white/10">
            No active tables — seat a table or take Walk-in
          </div>
        ) : null}

        {tables.length ? (
          designed ? (
            <div className="relative mt-2 min-h-[14rem] overflow-auto rounded-2xl bg-slate-100/80 ring-1 ring-slate-900/5 dark:bg-slate-900/50 dark:ring-white/10">
              <div className="relative min-h-[18rem] w-full" data-testid="floor-layout-canvas">
                {orderedLive.map((t) => {
                  if (t.layoutX == null || t.layoutY == null) return null;
                  const w = t.layoutW ?? 12;
                  const h = Math.max(t.layoutH ?? 12, 10);
                  return (
                    <div
                      key={t.id}
                      className="absolute"
                      style={{
                        left: `${t.layoutX}%`,
                        top: `${t.layoutY}%`,
                        width: `${w}%`,
                        height: `${h}%`,
                      }}
                    >
                      <TableTile
                        t={t}
                        active={activeId === t.id}
                        onSelect={onSelect}
                        onOpenDetail={onOpenDetail}
                        onClear={onClear}
                        hideAmounts={hideAmounts}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-2 grid auto-rows-fr grid-cols-2 gap-2 pb-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {orderedLive.map((t) => (
                <TableTile
                  hideAmounts={hideAmounts}
                  key={t.id}
                  t={t}
                  active={activeId === t.id}
                  onSelect={onSelect}
                  onOpenDetail={onOpenDetail}
                  onClear={onClear}
                />
              ))}
            </div>
          )
        ) : null}

        <div className="mt-2 flex flex-wrap items-center gap-2 px-0.5 pb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">
          {(["free", "ordered", "cooking", "eating", "qr", "bill"] as TableStage[]).map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${TABLE_STAGE_TONE[s].dot}`} />
              {TABLE_STAGE_LABEL[s]}
            </span>
          ))}
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-3 gap-2">
        {(
          [
            [
              "Walk-in",
              onWalkIn,
              "bg-teal-50 text-teal-950 ring-teal-200/80 dark:bg-teal-950/40 dark:text-teal-50 dark:ring-teal-500/30",
              "text-teal-600/80 dark:text-teal-300/80",
            ],
            [
              "Takeaway",
              onTakeaway,
              "bg-amber-50 text-amber-950 ring-amber-200/80 dark:bg-amber-950/40 dark:text-amber-50 dark:ring-amber-500/30",
              "text-amber-700/80 dark:text-amber-300/80",
            ],
            [
              "Delivery",
              onDelivery,
              "bg-sky-50 text-sky-950 ring-sky-200/80 dark:bg-sky-950/40 dark:text-sky-50 dark:ring-sky-500/30",
              "text-sky-600/80 dark:text-sky-300/80",
            ],
          ] as const
        ).map(([label, fn, face, kicker]) => (
          <button
            key={label}
            type="button"
            onClick={fn}
            className={`rounded-xl px-3 py-2 text-left ring-1 transition-transform active:scale-[0.98] cursor-pointer ${face}`}
          >
            <span className={`block text-[9px] font-semibold uppercase tracking-[0.14em] ${kicker}`}>
              New
            </span>
            <span className="mt-0.5 block text-[13px] font-semibold">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

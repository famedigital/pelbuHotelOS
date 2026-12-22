import type { FloorLiveStats } from "../../lib/pos-hosp/floor-live-stats";
import { TABLE_STAGE_TONE, type TableStage } from "../../lib/pos-hosp/table-stage";

export type FloorStatFilter =
  | "all"
  | "cooking"
  | "eating"
  | "ordered"
  | "qr"
  | "bill"
  | "unpaid";

type Props = {
  stats: FloorLiveStats;
  onOpenFilter?: (filter: FloorStatFilter) => void;
  /** Hide Nu unpaid totals (cashier / floor staff). */
  hideAmounts?: boolean;
};

function StatChip({
  label,
  value,
  hint,
  dot,
  emphasize,
  onClick,
}: {
  label: string;
  value: string | number;
  hint?: string;
  dot?: string;
  emphasize?: boolean;
  onClick?: () => void;
}) {
  const cls = `flex min-w-[4.25rem] flex-1 flex-col rounded-xl px-2.5 py-2 ring-1 text-left transition-transform ${
    emphasize
      ? "bg-[color:var(--jewel-pine)]/8 ring-[color:var(--jewel-pine)]/20"
      : "bg-white ring-slate-900/6 dark:bg-slate-950 dark:ring-white/8"
  } ${onClick ? "cursor-pointer active:scale-[0.98] hover:ring-slate-900/15" : ""}`;

  const body = (
    <>
      <span className="inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-400">
        {dot ? <span className={`h-1.5 w-1.5 rounded-full ${dot}`} /> : null}
        {label}
      </span>
      <span className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-slate-900 dark:text-white">
        {value}
      </span>
      {hint ? <span className="text-[10px] tabular-nums text-slate-400">{hint}</span> : null}
    </>
  );

  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick}>
        {body}
      </button>
    );
  }
  return <div className={cls}>{body}</div>;
}

/** Live floor pulse — general counts; stage chips open detail modal. */
export function FloorLiveStatsBar({ stats, onOpenFilter, hideAmounts = false }: Props) {
  const open = (f: FloorStatFilter) => () => onOpenFilter?.(f);

  return (
    <div
      className="flex flex-wrap gap-1.5"
      data-testid="floor-live-stats"
      aria-label="Live floor status"
    >
      <StatChip label="Orders" value={stats.orders} emphasize onClick={open("all")} />
      <StatChip
        label="Tables"
        value={stats.tables}
        hint={`${stats.freeTables} free`}
        onClick={open("all")}
      />
      <StatChip label="People" value={stats.people} onClick={open("all")} />
      <StatChip
        label="Cooking"
        value={stats.cooking}
        dot={TABLE_STAGE_TONE.cooking.dot}
        onClick={open("cooking")}
      />
      <StatChip
        label="Eating"
        value={stats.eating}
        dot={TABLE_STAGE_TONE.eating.dot}
        onClick={open("eating")}
      />
      <StatChip
        label="Ordered"
        value={stats.ordered}
        dot={TABLE_STAGE_TONE.ordered.dot}
        onClick={open("ordered")}
      />
      {(stats.qr > 0 || stats.bill > 0) && (
        <>
          <StatChip
            label="QR"
            value={stats.qr}
            dot={TABLE_STAGE_TONE.qr.dot}
            onClick={open("qr")}
          />
          <StatChip
            label="Bill"
            value={stats.bill}
            dot={TABLE_STAGE_TONE.bill.dot}
            onClick={open("bill")}
          />
        </>
      )}
      <StatChip
        label="Unpaid"
        value={stats.unpaid}
        hint={
          hideAmounts
            ? undefined
            : stats.unpaidNu > 0
              ? `Nu ${stats.unpaidNu.toLocaleString("en-BT")}`
              : undefined
        }
        onClick={open("unpaid")}
      />
      {!hideAmounts ? (
        <StatChip label="Paid" value={stats.paid} hint="today" emphasize />
      ) : (
        <StatChip label="Closed" value={stats.paid} hint="today" emphasize />
      )}
    </div>
  );
}

export function filterTablesByStat(
  tables: Array<{ stage?: TableStage | null; totalNu?: number | null; checkId?: string | null }>,
  filter: FloorStatFilter,
) {
  if (filter === "all") return tables;
  if (filter === "unpaid") return tables.filter((t) => t.checkId && (t.totalNu ?? 0) > 0);
  return tables.filter((t) => t.stage === filter);
}

export function floorStatTitle(filter: FloorStatFilter): string {
  switch (filter) {
    case "cooking":
      return "Cooking tables";
    case "eating":
      return "Eating tables";
    case "ordered":
      return "Ordered tables";
    case "qr":
      return "QR pending";
    case "bill":
      return "Bill requested";
    case "unpaid":
      return "Unpaid tickets";
    default:
      return "Live tables";
  }
}

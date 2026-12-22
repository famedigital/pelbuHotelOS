import {
  TABLE_STAGE_LABEL,
  TABLE_STAGE_TONE,
  type TableStage,
} from "../../lib/pos-hosp/table-stage";

export type TableBadge = "free" | "occupied" | "pending_qr" | "bill_requested";

export type AmbientTableDish = {
  name: string;
  qty: number;
};

export type AmbientTable = {
  id: string;
  label: string;
  /** Physical zone — Floor, Outside, … */
  area?: string;
  badge: TableBadge;
  stage?: TableStage;
  totalNu?: number;
  checkId?: string | null;
  unfiredCount?: number;
  pendingCount?: number;
  seats?: number;
  covers?: number;
  elapsedSec?: number;
  dishes?: AmbientTableDish[];
  dishCount?: number;
  canClear?: boolean;
  layoutX?: number | null;
  layoutY?: number | null;
  layoutH?: number;
  layoutW?: number;
  shape?: "round" | "rect";
  /** Blink until timestamp ms */
  alertUntil?: number;
  /** Guest Waiter / Water ping */
  serviceCall?: { kind: "waiter" | "water"; at: number } | null;
};

type Props = {
  tables: AmbientTable[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onWalkIn: () => void;
  onTakeaway: () => void;
  onDelivery: () => void;
};

function stageOf(t: AmbientTable): TableStage {
  return t.stage || (t.badge === "pending_qr" ? "qr" : t.badge === "bill_requested" ? "bill" : t.badge === "occupied" ? "seated" : "free");
}

export function AmbientTableStrip({
  tables,
  activeId,
  onSelect,
  onWalkIn,
  onTakeaway,
  onDelivery,
}: Props) {
  const now = Date.now();
  return (
    <div
      className="z-20 flex flex-wrap items-stretch gap-2 px-0.5 py-0.5"
      data-testid="ambient-table-strip"
    >
      {tables.map((t) => {
        const active = activeId === t.id;
        const stage = stageOf(t);
        const tone = TABLE_STAGE_TONE[stage];
        const blinking = (t.alertUntil ?? 0) > now;
        const pax = t.covers ?? 0;
        return (
          <button
            key={t.id}
            type="button"
            className={`relative flex min-w-[4.75rem] flex-1 basis-[4.75rem] flex-col justify-between rounded-2xl px-3 py-2.5 text-left transition-[transform,background-color,box-shadow,ring-color] duration-150 active:scale-[0.98] cursor-pointer ring-2 ${tone.fill} ${tone.ink} ${
              active
                ? "shadow-[0_8px_24px_rgba(15,61,46,0.2)] ring-[color:var(--jewel-pine)] ring-offset-2 ring-offset-white dark:ring-offset-slate-950"
                : tone.ring
            } ${blinking ? "animate-pulse ring-[color:var(--jewel-saffron)]" : ""}`}
            onClick={() => onSelect(t.id)}
            data-pressed={active ? "true" : undefined}
            data-stage={stage}
          >
            <div className="flex items-start justify-between gap-1">
              <span className="font-display text-lg font-semibold leading-none tracking-tight">{t.label}</span>
              <span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide dark:bg-white/10">
                {TABLE_STAGE_LABEL[stage]}
              </span>
            </div>
            <span className="mt-2 font-mono text-[10px] tabular-nums opacity-70">
              {stage !== "free" && t.totalNu != null
                ? `Nu ${t.totalNu.toFixed(0)}${pax ? ` · ${pax}p` : ""}`
                : TABLE_STAGE_LABEL[stage]}
            </span>
            {stage === "qr" || stage === "ordered" || stage === "cooking" ? (
              <span className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${tone.dot}`} />
            ) : null}
          </button>
        );
      })}
      <button
        type="button"
        className="min-w-[4.75rem] flex-1 basis-[4.75rem] rounded-2xl bg-teal-600/90 px-3 py-2.5 text-left text-white shadow-sm cursor-pointer"
        onClick={onWalkIn}
        data-testid="channel-walk-in"
      >
        <span className="font-display text-sm font-semibold">Walk-in</span>
      </button>
      <button
        type="button"
        className="min-w-[4.75rem] flex-1 basis-[4.75rem] rounded-2xl bg-amber-500/90 px-3 py-2.5 text-left text-white shadow-sm cursor-pointer"
        onClick={onTakeaway}
        data-testid="channel-takeaway"
      >
        <span className="font-display text-sm font-semibold">Takeaway</span>
      </button>
      <button
        type="button"
        className="min-w-[4.75rem] flex-1 basis-[4.75rem] rounded-2xl bg-sky-500/90 px-3 py-2.5 text-left text-white shadow-sm cursor-pointer"
        onClick={onDelivery}
        data-testid="channel-delivery"
      >
        <span className="font-display text-sm font-semibold">Delivery</span>
      </button>
    </div>
  );
}

/**
 * Live floor service stage — derived from check/line truth (Toast-style).
 * Never invent Cooking without Fire.
 */

export type TableStage =
  | "free"
  | "seated"
  | "ordered"
  | "cooking"
  | "eating"
  | "qr"
  | "bill";

export type StageInput = {
  checkId: string | null;
  tableStatus?: string | null;
  pendingCount: number;
  /** Approved lines still needing Fire */
  unfiredCount: number;
  /** Any approved line has fired_qty > 0 */
  hasFired: boolean;
  /** Approved (or pending) dish lines on ticket */
  liveLineCount: number;
};

export const TABLE_STAGE_LABEL: Record<TableStage, string> = {
  free: "Free",
  seated: "Seated",
  ordered: "Ordered",
  cooking: "Cooking",
  eating: "Eating",
  qr: "QR",
  bill: "Bill",
};

/** Tailwind-ish class packs for strip/board tiles (light Counter). */
export const TABLE_STAGE_TONE: Record<
  TableStage,
  { fill: string; ink: string; ring: string; dot: string }
> = {
  free: {
    fill: "bg-slate-50 dark:bg-slate-900/40",
    ink: "text-slate-500",
    ring: "ring-slate-900/8 dark:ring-white/8",
    dot: "bg-slate-300",
  },
  seated: {
    fill: "bg-[color:var(--jewel-pine)]/10",
    ink: "text-[color:var(--jewel-pine)]",
    ring: "ring-[color:var(--jewel-pine)]/25",
    dot: "bg-[color:var(--jewel-pine)]",
  },
  ordered: {
    fill: "bg-amber-100 dark:bg-amber-950/50",
    ink: "text-amber-950 dark:text-amber-100",
    ring: "ring-amber-500/45",
    dot: "bg-amber-500",
  },
  cooking: {
    fill: "bg-orange-200 dark:bg-orange-950/55",
    ink: "text-orange-950 dark:text-orange-50",
    ring: "ring-orange-500/50",
    dot: "bg-orange-600",
  },
  eating: {
    fill: "bg-emerald-200 dark:bg-emerald-950/50",
    ink: "text-emerald-950 dark:text-emerald-50",
    ring: "ring-emerald-600/45",
    dot: "bg-emerald-600",
  },
  qr: {
    fill: "bg-violet-100 dark:bg-violet-950/50",
    ink: "text-violet-950 dark:text-violet-100",
    ring: "ring-violet-500/45",
    dot: "bg-violet-500",
  },
  bill: {
    fill: "bg-sky-100 dark:bg-sky-950/50",
    ink: "text-sky-950 dark:text-sky-100",
    ring: "ring-sky-500/45",
    dot: "bg-sky-500",
  },
};

/** Counter floor: hide free / empty-seated — only tables with real activity. */
export function isActiveFloorTable(input: {
  id: string;
  activeId?: string | null;
  stage?: TableStage | null;
  pendingCount?: number;
  dishCount?: number;
  unfiredCount?: number;
}): boolean {
  if (input.activeId && input.id === input.activeId) return true;
  const stage = input.stage || "free";
  if (stage === "free") return false;
  if (stage === "seated") {
    return (
      (input.pendingCount || 0) > 0 ||
      (input.dishCount || 0) > 0 ||
      (input.unfiredCount || 0) > 0
    );
  }
  return true;
}

export function deriveTableStage(input: StageInput): TableStage {
  const status = String(input.tableStatus || "").toLowerCase();
  if (status === "billed" || status === "bill_requested") return "bill";
  if ((input.pendingCount || 0) > 0) return "qr";
  if (!input.checkId) return "free";
  if ((input.liveLineCount || 0) <= 0) return "seated";
  const unfired = input.unfiredCount || 0;
  const hasFired = Boolean(input.hasFired);
  // After Send: kitchen owns the ticket → cooking (orange). Eating = kitchen clear / dining.
  if (hasFired && unfired > 0) return "cooking";
  if (hasFired && unfired <= 0) return "eating";
  if (unfired > 0) return "ordered";
  return "seated";
}

export function clampLayoutPct(n: number, min = 0, max = 100): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function snapLayoutPct(n: number, step = 2): number {
  const s = Math.max(1, step);
  return Math.round(clampLayoutPct(n) / s) * s;
}

export function normalizeTableLayout(input: {
  layoutX?: number | null;
  layoutY?: number | null;
  layoutW?: number | null;
  layoutH?: number | null;
  shape?: string | null;
}): {
  layoutX: number | null;
  layoutY: number | null;
  layoutW: number;
  layoutH: number;
  shape: "round" | "rect";
} {
  const has =
    input.layoutX != null &&
    input.layoutY != null &&
    Number.isFinite(Number(input.layoutX)) &&
    Number.isFinite(Number(input.layoutY));
  const w = clampLayoutPct(Number(input.layoutW ?? 12), 6, 40);
  const h = clampLayoutPct(Number(input.layoutH ?? 12), 6, 40);
  const shape = input.shape === "rect" ? "rect" : "round";
  if (!has) {
    return { layoutX: null, layoutY: null, layoutW: w, layoutH: h, shape };
  }
  const x = snapLayoutPct(Number(input.layoutX));
  const y = snapLayoutPct(Number(input.layoutY));
  return {
    layoutX: clampLayoutPct(x, 0, 100 - w),
    layoutY: clampLayoutPct(y, 0, 100 - h),
    layoutW: w,
    layoutH: h,
    shape,
  };
}

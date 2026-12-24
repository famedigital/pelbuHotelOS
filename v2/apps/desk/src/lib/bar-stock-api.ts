/** Desk client for bar.* commands — server ledger is the only truth (no local drain / counts). */
import { BAR_GROUPS, BAR_ISSUE_REASONS, type BarGroup, type BarIssueReason } from "@hos-v2/domain";
import { newIdempotencyKey, runCommandRaw } from "./api";

export { BAR_GROUPS, BAR_ISSUE_REASONS };
export type { BarGroup, BarIssueReason };

export type Fail = { ok: false; error: string; code?: string };
export type Res<T> = { ok: true; data: T } | Fail;

export type ShelfDisplay = {
  cartons: number;
  bottles: number;
  openMl: number;
  openPegs: number | null;
  totalPegs: number | null;
  fullBottles: number;
  negative: boolean;
};

export type BarBoardItem = {
  skuId: string;
  code: string;
  name: string;
  barGroup: BarGroup | null;
  trackBar: boolean;
  shelfOrder: number;
  /** `ml` = spirits/wine ledger in ml; `bottle` = beer/cans counted per bottle. */
  unit: "ml" | "bottle";
  bottleMl: number | null;
  /** Label size (ml), including beer/mixer cans counted as bottles. */
  sizeMl: number | null;
  caseSize: number | null;
  pourMl: number;
  pegPriceNu: number | null;
  sellPriceNu: number | null;
  costPerBase: number;
  onHandBase: number;
  shelf: ShelfDisplay;
  parLevelBase: number;
  belowPar: boolean;
  soldTodayBase: number;
  soldTodayNu: number;
  soldSinceCountBase: number;
  issuedSinceCountBase: number;
  receivedSinceCountBase: number;
  oversoldSinceCount: number;
  lastVarianceBase: number | null;
  lastVarianceNu: number | null;
};

export type BarBoard = {
  items: BarBoardItem[];
  total: number;
  lastCountAt: string | null;
  openCount: { id: string; status: string } | null;
};

export type BarMove = {
  id: string;
  kind: string;
  reason: string | null;
  qtyBase: number;
  note: string;
  oversold: boolean;
  at: string;
  refType: string | null;
  refId: string | null;
  by: string | null;
  billNo: string | null;
  tableLabel: string | null;
  forStaff: string | null;
  approvedBy: string | null;
};

export type CountItem = {
  skuId: string;
  code: string;
  name: string;
  barGroup: BarGroup | null;
  shelfOrder: number;
  bottleMl: number | null;
  caseSize: number | null;
  pourMl: number;
};

export type CountLine = {
  skuId: string;
  sealedCartons: number;
  fullBottles: number;
  openTenths: number[];
  countedBase: number;
  /** Present only after submit and only for managers (blind while draft). */
  openingBase?: number;
  receivedBase?: number;
  soldBase?: number;
  issuedBase?: number;
  expectedBase?: number;
  varianceBase?: number;
  varianceNu?: number;
  varianceCostNu?: number;
};

export type BarCount = {
  id: string;
  status: "draft" | "submitted" | "accepted";
  kind: "shift" | "opening";
  outgoingStaffId: string | null;
  outgoingName: string | null;
  incomingStaffId: string | null;
  incomingName: string | null;
  startedAt: string;
  submittedAt: string | null;
  acceptedAt: string | null;
  varianceNu: number | null;
  note: string;
  items: CountItem[];
  lines: CountLine[];
  revealed: boolean;
};

export type BarStaff = { id: string; name: string; role: string };

export type CountCurrent = { count: BarCount | null; items: CountItem[]; staff: BarStaff[] };

export type VarianceReport = {
  from: string;
  to: string;
  shifts: Array<{
    countId: string;
    acceptedAt: string;
    varianceNu: number;
    outgoing: string | null;
    incoming: string | null;
    shortLines: number;
  }>;
  bottles: Array<{
    skuId: string;
    name: string;
    varianceBase: number;
    variancePegs: number | null;
    unit: "ml" | "bottle";
    varianceNu: number;
    counts: number;
  }>;
  bartenders: Array<{ name: string; varianceNu: number; shifts: number }>;
  issues: Array<{ reason: string; qtyBase: number; costNu: number; count: number }>;
  pourCost: { usedCostNu: number; revenueNu: number; pct: number | null };
  barVoidsAfterFire: { count: number; nu: number };
};

export const ISSUE_REASON_LABEL: Record<BarIssueReason, string> = {
  staff_drink: "Staff drink",
  spillage: "Spillage",
  breakage: "Breakage",
  comp_guest: "Comp (guest)",
  kitchen_use: "Kitchen use",
  transfer_out: "Transfer out",
  expired: "Expired / spoilt",
};

export const BAR_GROUP_LABEL: Record<BarGroup, string> = {
  whisky: "Whisky",
  rum: "Rum",
  vodka: "Vodka",
  gin: "Gin",
  beer: "Beer",
  wine: "Wine",
  local_ara: "Ara / local",
  other: "Other",
};

export function fetchBarBoard(input: {
  group?: BarGroup;
  q?: string;
  includeUntracked?: boolean;
  limit?: number;
  offset?: number;
}): Promise<Res<BarBoard>> {
  return runCommandRaw<BarBoard>("bar.board", {
    ...(input.group ? { group: input.group } : {}),
    ...(input.q?.trim() ? { q: input.q.trim() } : {}),
    includeUntracked: input.includeUntracked ?? false,
    limit: input.limit ?? 150,
    offset: input.offset ?? 0,
  });
}

export function setupBarBottlesFromMenu(): Promise<
  Res<{ created: number; updated: number; tracked: number; codes: string[] }>
> {
  return runCommandRaw("bar.setup.fromMenu", { idempotencyKey: newIdempotencyKey() });
}

export function fetchSkuTimeline(skuId: string): Promise<Res<{ moves: BarMove[] }>> {
  return runCommandRaw<{ moves: BarMove[] }>("bar.sku.timeline", { skuId, limit: 80 });
}

export function updateBarSku(input: {
  skuId: string;
  trackBar?: boolean;
  barGroup?: BarGroup | null;
  parLevel?: number;
  shelfOrder?: number;
  pegPriceNu?: number | null;
  sellPriceNu?: number | null;
}): Promise<Res<{ skuId: string }>> {
  return runCommandRaw<{ skuId: string }>("bar.skus.update", { ...input });
}

export function logBarIssue(input: {
  skuId: string;
  unit: "peg" | "bottle" | "ml";
  qty: number;
  reason: BarIssueReason;
  forStaffId?: string;
  note?: string;
  managerPin?: string;
  idempotencyKey: string;
}): Promise<Res<{ issueId: string; qtyBase: number; replay: boolean; onHand: number | null }>> {
  return runCommandRaw("bar.issue", {
    skuId: input.skuId,
    unit: input.unit,
    qty: input.qty,
    reason: input.reason,
    ...(input.forStaffId ? { forStaffId: input.forStaffId } : {}),
    note: input.note?.trim() ?? "",
    ...(input.managerPin ? { managerPin: input.managerPin } : {}),
    idempotencyKey: input.idempotencyKey,
  });
}

export function fetchCountCurrent(countId?: string): Promise<Res<CountCurrent>> {
  return runCommandRaw<CountCurrent>("bar.count.current", countId ? { countId } : {});
}

export function startBarCount(input: {
  kind: "shift" | "opening";
  outgoingStaffId?: string;
  note?: string;
}): Promise<Res<{ count: BarCount | null }>> {
  return runCommandRaw<{ count: BarCount | null }>("bar.count.start", {
    kind: input.kind,
    ...(input.outgoingStaffId ? { outgoingStaffId: input.outgoingStaffId } : {}),
    note: input.note ?? "",
    idempotencyKey: newIdempotencyKey(),
  });
}

export function saveCountLines(
  countId: string,
  lines: Array<{ skuId: string; sealedCartons: number; fullBottles: number; openTenths: number[] }>,
): Promise<Res<{ saved: number }>> {
  return runCommandRaw<{ saved: number }>("bar.count.saveLines", {
    countId,
    lines,
    idempotencyKey: newIdempotencyKey(),
  });
}

export function submitBarCount(input: {
  countId: string;
  outgoingStaffId: string;
  outgoingPin: string;
  incomingStaffId: string;
  incomingPin: string;
}): Promise<Res<{ count: BarCount | null }>> {
  return runCommandRaw<{ count: BarCount | null }>("bar.count.submit", {
    ...input,
    idempotencyKey: newIdempotencyKey(),
  });
}

export function acceptBarCount(countId: string): Promise<Res<{ count: BarCount | null; alerts: number }>> {
  return runCommandRaw<{ count: BarCount | null; alerts: number }>("bar.count.accept", {
    countId,
    idempotencyKey: newIdempotencyKey(),
  });
}

export function fetchVarianceReport(from: string, to: string): Promise<Res<VarianceReport>> {
  return runCommandRaw<VarianceReport>("bar.variance.report", { from, to });
}

/** "2 ctn · 5 btl · 3.4 pegs" — what a bartender reads off the shelf. */
export function shelfText(item: Pick<BarBoardItem, "unit" | "shelf" | "caseSize">): string {
  const s = item.shelf;
  if (s.negative) return "Below zero — count needed";
  const parts: string[] = [];
  if (item.caseSize && s.cartons > 0) parts.push(`${s.cartons} ctn`);
  parts.push(`${s.bottles} btl`);
  if (item.unit === "ml" && s.openMl > 0) {
    parts.push(s.openPegs != null ? `${fmtNum(s.openPegs)} pegs open` : `${fmtNum(s.openMl)} ml open`);
  }
  return parts.join(" · ");
}

/** Quantity in the SKU's own language: pegs for spirits, bottles for beer. */
export function baseToHuman(base: number, item: { unit: "ml" | "bottle"; pourMl: number }): string {
  if (item.unit === "bottle") return `${fmtNum(base)} btl`;
  return `${fmtNum(base / item.pourMl)} pegs`;
}

export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * Bill-wise receivable / payable voucher math (ported from GoKora
 * `shared/finance/bill-allocate.ts`). Pure — validation and live preview only;
 * the server re-reads open balances under row locks before posting.
 */

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export type BillAllocationLine = { targetId: string; amount: number };

/** Suggest Apply on tick: min(pending, paid − already applied). */
export function suggestApplyFill(input: {
  paid: number;
  pending: number;
  alreadyApplied: number;
}): number {
  const remaining = Math.max(0, round2(round2(input.paid) - round2(Math.max(0, input.alreadyApplied))));
  const pending = round2(input.pending);
  if (!(remaining > 0.005) || !(pending > 0.005)) return 0;
  return round2(Math.min(pending, remaining));
}

/**
 * Fail-closed check before writing voucher + allocation rows.
 * Each line ≤ open pending on that bill; sum(lines) ≤ voucher amount.
 * Duplicate targets are merged. Leftover is returned as on-account.
 */
export function validateBillAllocations(input: {
  amount: number;
  allocations: BillAllocationLine[];
  openPendingByTargetId: Map<string, number> | Record<string, number>;
}):
  | { ok: true; lines: BillAllocationLine[]; allocated: number; onAccount: number }
  | { ok: false; error: string } {
  const amount = round2(input.amount);
  if (!(amount > 0.005)) return { ok: false, error: "Amount required" };
  const pendingMap =
    input.openPendingByTargetId instanceof Map
      ? input.openPendingByTargetId
      : new Map(Object.entries(input.openPendingByTargetId));

  const merged = new Map<string, number>();
  for (const raw of input.allocations) {
    const targetId = String(raw.targetId || "").trim();
    const lineAmt = round2(raw.amount);
    if (!targetId) return { ok: false, error: "Allocation target required" };
    if (!(lineAmt > 0.005)) return { ok: false, error: "Allocation amount must be positive" };
    merged.set(targetId, round2((merged.get(targetId) ?? 0) + lineAmt));
  }

  const lines: BillAllocationLine[] = [];
  let sum = 0;
  for (const [targetId, lineAmt] of merged) {
    if (!pendingMap.has(targetId)) return { ok: false, error: "Bill is not open for this party" };
    const open = round2(Number(pendingMap.get(targetId) ?? 0));
    if (lineAmt - open > 0.001) return { ok: false, error: "Allocation exceeds bill pending" };
    lines.push({ targetId, amount: lineAmt });
    sum = round2(sum + lineAmt);
  }
  if (sum - amount > 0.001) return { ok: false, error: "Allocations exceed payment amount" };
  return { ok: true, lines, allocated: sum, onAccount: round2(amount - sum) };
}

/** Oldest-first fill for the remaining unallocated amount (desk prefill). */
export function fillOldestFirst(
  amount: number,
  bills: { targetId: string; pending: number }[],
  pinned: BillAllocationLine[] = [],
): BillAllocationLine[] {
  const out = new Map<string, number>();
  for (const p of pinned) out.set(p.targetId, round2((out.get(p.targetId) ?? 0) + p.amount));
  let left = round2(amount - [...out.values()].reduce((s, v) => s + v, 0));
  for (const b of bills) {
    if (left <= 0.005) break;
    const already = out.get(b.targetId) ?? 0;
    const room = round2(b.pending - already);
    if (!(room > 0.005)) continue;
    const take = round2(Math.min(room, left));
    out.set(b.targetId, round2(already + take));
    left = round2(left - take);
  }
  return [...out.entries()]
    .filter(([, v]) => v > 0.005)
    .map(([targetId, amount]) => ({ targetId, amount }));
}

/** Live preview while staff enter Paid + per-bill Apply amounts. */
export function previewPartyVoucher(input: {
  outstanding: number;
  paid: number;
  applies: { targetId: string; pending: number; apply: number }[];
  /** Allow paying more than outstanding / with no bill ticked (on-account advance). */
  allowOnAccount: boolean;
}): {
  ok: boolean;
  error?: string;
  allocated: number;
  onAccount: number;
  balanceAfter: number;
  billAfter: { targetId: string; pendingAfter: number }[];
} {
  const outstanding = round2(input.outstanding);
  const paid = round2(input.paid);
  const billAfter = input.applies.map((a) => ({
    targetId: a.targetId,
    pendingAfter: round2(a.pending - Math.max(0, a.apply)),
  }));
  if (!(paid > 0.005)) {
    return { ok: false, error: "Enter paid amount", allocated: 0, onAccount: 0, balanceAfter: outstanding, billAfter };
  }
  let allocated = 0;
  for (const a of input.applies) {
    const apply = round2(Math.max(0, a.apply));
    if (apply - round2(a.pending) > 0.001) {
      return {
        ok: false,
        error: "Apply exceeds bill pending",
        allocated,
        onAccount: 0,
        balanceAfter: outstanding,
        billAfter,
      };
    }
    allocated = round2(allocated + apply);
  }
  if (allocated - paid > 0.001) {
    return {
      ok: false,
      error: "Allocations exceed paid amount",
      allocated,
      onAccount: 0,
      balanceAfter: outstanding,
      billAfter,
    };
  }
  const onAccount = round2(paid - allocated);
  if (onAccount > 0.005 && !input.allowOnAccount) {
    return {
      ok: false,
      error: allocated <= 0.005 ? "Select at least one bill to apply" : "Allocate the full amount to bills",
      allocated,
      onAccount,
      balanceAfter: outstanding,
      billAfter,
    };
  }
  return {
    ok: true,
    allocated,
    onAccount,
    balanceAfter: round2(Math.max(0, outstanding - allocated)),
    billAfter,
  };
}

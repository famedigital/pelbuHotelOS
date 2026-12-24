/**
 * Bills Receivable / Payable desk (GoKora parity) — aging buckets, per-bill
 * paid status and the party ledger with running balance. Pure reporting math.
 */

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const DAY_MS = 86_400_000;

function ymdMs(ymd: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
}

export function daysBetweenYmd(from: string, to: string): number {
  const a = ymdMs(from);
  const b = ymdMs(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / DAY_MS);
}

export type AgingBucketKey = "b0_30" | "b31_60" | "b61_90" | "b90_plus";

export function bucketForAge(ageDays: number): AgingBucketKey {
  if (ageDays <= 30) return "b0_30";
  if (ageDays <= 60) return "b31_60";
  if (ageDays <= 90) return "b61_90";
  return "b90_plus";
}

export type PartyAging = {
  b0_30: number;
  b31_60: number;
  b61_90: number;
  b90_plus: number;
  /** Open bills dated after as-of (e.g. stays not yet checked out). */
  notDue: number;
  /** All open pending, aged + not due. */
  pending: number;
  oldestAgeDays: number;
  openBillCount: number;
};

export function emptyPartyAging(): PartyAging {
  return { b0_30: 0, b31_60: 0, b61_90: 0, b90_plus: 0, notDue: 0, pending: 0, oldestAgeDays: 0, openBillCount: 0 };
}

/** Bucket open bills by age from bill date to as-of. Non-positive pending is ignored. */
export function agePartyBills(
  bills: { billDate: string; pending: number }[],
  asOf: string,
): PartyAging {
  const out = emptyPartyAging();
  for (const b of bills) {
    const pending = round2(b.pending);
    if (!(pending > 0.005)) continue;
    out.openBillCount += 1;
    out.pending = round2(out.pending + pending);
    const age = daysBetweenYmd(b.billDate, asOf);
    if (age < 0) {
      out.notDue = round2(out.notDue + pending);
      continue;
    }
    const key = bucketForAge(age);
    out[key] = round2(out[key] + pending);
    if (age > out.oldestAgeDays) out.oldestAgeDays = age;
  }
  return out;
}

export function addPartyAging(a: PartyAging, b: PartyAging): PartyAging {
  return {
    b0_30: round2(a.b0_30 + b.b0_30),
    b31_60: round2(a.b31_60 + b.b31_60),
    b61_90: round2(a.b61_90 + b.b61_90),
    b90_plus: round2(a.b90_plus + b.b90_plus),
    notDue: round2(a.notDue + b.notDue),
    pending: round2(a.pending + b.pending),
    oldestAgeDays: Math.max(a.oldestAgeDays, b.oldestAgeDays),
    openBillCount: a.openBillCount + b.openBillCount,
  };
}

export type BillPayStatus = "unpaid" | "partial" | "paid";

export function billPayStatus(billAmount: number, pending: number): BillPayStatus {
  const bill = round2(billAmount);
  const open = round2(Math.max(0, pending));
  if (!(bill > 0.005) || open <= 0.005) return "paid";
  if (open >= bill - 0.005) return "unpaid";
  return "partial";
}

/**
 * Chips for the Bills popup: Unpaid = everything still owed (incl. remainder on
 * partial bills), Partial paid = cleared part of partial bills, Paid = settled bills.
 */
export function summarizeBillStatus(bills: { amount: number; pending: number }[]): {
  unpaid: number;
  partialPaid: number;
  paid: number;
  all: number;
  counts: { total: number; unpaid: number; partial: number; paid: number };
} {
  const s = { unpaid: 0, partialPaid: 0, paid: 0, all: 0 };
  const counts = { total: 0, unpaid: 0, partial: 0, paid: 0 };
  for (const b of bills) {
    const amount = round2(b.amount);
    const pending = round2(Math.max(0, b.pending));
    const status = billPayStatus(amount, pending);
    counts.total += 1;
    counts[status] += 1;
    s.all = round2(s.all + amount);
    if (status === "unpaid") s.unpaid = round2(s.unpaid + pending);
    else if (status === "partial") {
      s.unpaid = round2(s.unpaid + pending);
      s.partialPaid = round2(s.partialPaid + (amount - pending));
    } else s.paid = round2(s.paid + amount);
  }
  return { ...s, counts };
}

export type LedgerSide = "receivable" | "payable";

/** `increase` raises what the party owes us (receivable) / what we owe them (payable). */
export type PartyLedgerEntry = {
  id: string;
  date: string;
  effect: "increase" | "decrease";
  amount: number;
  voucherType: string;
  vchNo: string;
  label: string;
  targetId?: string | null;
  appliedTo?: { targetId: string; refNo: string; amount: number }[];
  /** Stored party voucher id when this row is a receipt, payment, or on-account slip. */
  voucherId?: string | null;
};

export type PartyLedgerRow = PartyLedgerEntry & {
  debit: number;
  credit: number;
  balance: number;
};

/**
 * Receivable: increases are Debit, decreases Credit. Payable: bills are Credit,
 * payments Debit. Balance is always "amount owed" (positive = open).
 * Entries before `from` fold into opening; entries after `to` are dropped.
 */
export function buildPartyLedger(input: {
  side: LedgerSide;
  entries: PartyLedgerEntry[];
  from?: string | null;
  to?: string | null;
}): { opening: number; rows: PartyLedgerRow[]; closing: number } {
  const sorted = [...input.entries]
    .filter((e) => round2(e.amount) > 0.005)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.effect === b.effect ? 0 : a.effect === "increase" ? -1 : 1) ||
        a.id.localeCompare(b.id),
    );
  let opening = 0;
  const rows: PartyLedgerRow[] = [];
  let bal = 0;
  for (const e of sorted) {
    if (input.to && e.date > input.to) continue;
    const signed = e.effect === "increase" ? round2(e.amount) : -round2(e.amount);
    if (input.from && e.date < input.from) {
      opening = round2(opening + signed);
      continue;
    }
    if (rows.length === 0) bal = opening;
    bal = round2(bal + signed);
    const amt = round2(e.amount);
    const isDebit = input.side === "receivable" ? e.effect === "increase" : e.effect === "decrease";
    rows.push({ ...e, amount: amt, debit: isDebit ? amt : 0, credit: isDebit ? 0 : amt, balance: bal });
  }
  const closing = rows.length ? rows[rows.length - 1]!.balance : opening;
  return { opening, rows, closing };
}

/**
 * Hotel books for a date range, ported from GoKora `shared/finance/books-build.ts`.
 * Sales come from folio revenue lines + walk-in POS (room-charged POS is already on a folio).
 * Trial balance closes on retained earnings (GoKora rule); receivables and payables are real
 * open balances passed in by the caller.
 */
import type { AccountGroup } from "./heads.js";
import { roundNu } from "./money.js";

export type LedgerLine = { id: string; ledger: string; debit: number; credit: number };

export type BooksInput = {
  from: string;
  to: string;
  /** Folio revenue by head (net of service charge and GST), plus SC and GST collected. */
  folioRevenue: { head: string; label: string; net: number; sc: number; gst: number }[];
  /** Walk-in POS sales settled outside folios. */
  posWalkIn: { net: number; sc: number; gst: number };
  /** Purchases and expenses grouped by account head. */
  spend: { head: string; department: string; accountGroup: AccountGroup; amount: number; inputGst: number }[];
  wages: number;
  utilities: number;
  vouchers: { kind: "receipt" | "payment" | "contra" | "journal"; amount: number; particulars: string }[];
  bankLines: { category: string; debit: number; credit: number }[];
  cash: number;
  bank: number;
  receivables: number;
  payables: number;
  openingStock: number;
  closingStock: number;
  gstRemitted: number;
};

const BANK_INCOME = ["Interest", "Refunds", "Other income"] as const;
const BANK_EXPENSE = ["Bank charges", "Other expense"] as const;

function sumBy<T>(rows: T[], f: (r: T) => number): number {
  return roundNu(rows.reduce((s, r) => s + f(r), 0));
}

function dc(n: number): { debit: number; credit: number } {
  return n >= 0 ? { debit: roundNu(n), credit: 0 } : { debit: 0, credit: roundNu(-n) };
}

export function buildHotelBooks(input: BooksInput) {
  const roomNet = sumBy(input.folioRevenue, (r) => r.net);
  const posNet = roundNu(input.posWalkIn.net);
  const salesNet = roundNu(roomNet + posNet);
  const scCollected = roundNu(sumBy(input.folioRevenue, (r) => r.sc) + input.posWalkIn.sc);
  const gstOut = roundNu(sumBy(input.folioRevenue, (r) => r.gst) + input.posWalkIn.gst);
  const gstIn = sumBy(input.spend, (s) => s.inputGst);

  const stockPurchases = sumBy(
    input.spend.filter((s) => s.accountGroup === "stock"),
    (s) => s.amount - s.inputGst,
  );
  const cogs = roundNu(input.openingStock + stockPurchases - input.closingStock);
  const direct = input.spend.filter((s) => s.accountGroup === "direct_expense");
  const indirect = input.spend.filter((s) => s.accountGroup === "indirect_expense");
  const directNu = sumBy(direct, (s) => s.amount - s.inputGst);
  const indirectNu = sumBy(indirect, (s) => s.amount - s.inputGst);

  const receipts = sumBy(input.vouchers.filter((v) => v.kind === "receipt"), (v) => v.amount);
  const payments = sumBy(
    input.vouchers.filter((v) => v.kind === "payment" && !/gst\s*remit/i.test(v.particulars)),
    (v) => v.amount,
  );
  const bankIncome = BANK_INCOME.map((c) => ({
    id: c,
    amount: sumBy(input.bankLines.filter((l) => l.category === c), (l) => l.credit),
  })).filter((r) => r.amount);
  const bankExpense = BANK_EXPENSE.map((c) => ({
    id: c,
    amount: sumBy(input.bankLines.filter((l) => l.category === c), (l) => l.debit),
  })).filter((r) => r.amount);

  const otherIncome = roundNu(sumBy(bankIncome, (r) => r.amount) + receipts + scCollected);
  const opex = roundNu(
    directNu + indirectNu + input.wages + input.utilities + payments + sumBy(bankExpense, (r) => r.amount),
  );
  const gross = roundNu(salesNet - cogs);
  const net = roundNu(gross + otherIncome - opex);

  const headLine = (prefix: string, rows: typeof direct, label: string): LedgerLine[] =>
    rows
      .filter((s) => s.amount > 0)
      .map((s, i) => ({
        id: `${prefix}-${i}`,
        ledger: `${label} · ${s.department} · ${s.head}`,
        debit: roundNu(s.amount - s.inputGst),
        credit: 0,
      }));

  const pnlRows: LedgerLine[] = [
    ...input.folioRevenue
      .filter((r) => r.net)
      .map((r) => ({ id: `rev-${r.head}`, ledger: r.label, debit: 0, credit: roundNu(r.net) })),
    ...(posNet ? [{ id: "rev-pos", ledger: "Walk-in POS sales", debit: 0, credit: posNet }] : []),
    { id: "open", ledger: "Opening stock", debit: roundNu(input.openingStock), credit: 0 },
    { id: "pur", ledger: "Stock purchases (ex GST)", debit: stockPurchases, credit: 0 },
    { id: "close", ledger: "Closing stock", debit: 0, credit: roundNu(input.closingStock) },
    { id: "cogs", ledger: "Cost of sales", ...dc(cogs) },
    ...(scCollected ? [{ id: "sc", ledger: "Service charge collected", debit: 0, credit: scCollected }] : []),
    ...bankIncome.map((r) => ({ id: `inc-${r.id}`, ledger: r.id, debit: 0, credit: r.amount })),
    ...(receipts ? [{ id: "receipts", ledger: "Sundry receipts", debit: 0, credit: receipts }] : []),
    ...headLine("dir", direct, "Direct"),
    ...headLine("ind", indirect, "Indirect"),
    ...(input.wages ? [{ id: "wages", ledger: "Wages (net pay)", debit: roundNu(input.wages), credit: 0 }] : []),
    ...(input.utilities ? [{ id: "util", ledger: "Utility bills", debit: roundNu(input.utilities), credit: 0 }] : []),
    ...bankExpense.map((r) => ({ id: `exp-${r.id}`, ledger: r.id, debit: r.amount, credit: 0 })),
    ...(payments ? [{ id: "payments", ledger: "Sundry payments", debit: payments, credit: 0 }] : []),
    { id: "net", ledger: net >= 0 ? "Net profit" : "Net loss", ...dc(-net) },
  ];

  const gstPayable = roundNu(Math.max(0, gstOut - gstIn - input.gstRemitted));
  const journalCapital = sumBy(input.vouchers.filter((v) => v.kind === "journal"), (v) => v.amount);
  const assets = roundNu(input.cash + input.bank + input.receivables + input.closingStock);
  const liabilities = roundNu(input.payables + gstPayable);
  const retained = roundNu(assets - liabilities - journalCapital - net);

  const balanceRows: LedgerLine[] = [
    { id: "a-cash", ledger: "Cash", ...dc(input.cash) },
    { id: "a-bank", ledger: "Bank", ...dc(input.bank) },
    { id: "a-ar", ledger: "Receivables (guest + agent folios)", ...dc(input.receivables) },
    { id: "a-stock", ledger: "Stock", ...dc(input.closingStock) },
    { id: "a-tot", ledger: "Total assets", ...dc(assets) },
    { id: "l-ap", ledger: "Payables (suppliers)", debit: 0, credit: roundNu(input.payables) },
    { id: "l-gst", ledger: "GST 5% DRC payable", debit: 0, credit: gstPayable },
    ...(journalCapital ? [{ id: "l-cap", ledger: "Opening capital", debit: 0, credit: journalCapital }] : []),
    { id: "l-pnl", ledger: net >= 0 ? "Current period profit" : "Current period loss", ...dc(-net) },
    { id: "l-ret", ledger: "Retained earnings", ...dc(-retained) },
  ];

  const trial: LedgerLine[] = [
    { id: "t-cash", ledger: "Cash", ...dc(input.cash) },
    { id: "t-bank", ledger: "Bank", ...dc(input.bank) },
    { id: "t-ar", ledger: "Receivables", ...dc(input.receivables) },
    { id: "t-stock", ledger: "Stock", ...dc(input.closingStock) },
    { id: "t-sales", ledger: "Sales (net)", debit: 0, credit: salesNet },
    { id: "t-cogs", ledger: "Cost of sales", ...dc(cogs) },
    ...(otherIncome ? [{ id: "t-oi", ledger: "Other income", debit: 0, credit: otherIncome }] : []),
    ...(opex ? [{ id: "t-ox", ledger: "Operating expenses", debit: opex, credit: 0 }] : []),
    { id: "t-ap", ledger: "Payables", debit: 0, credit: roundNu(input.payables) },
    { id: "t-gst", ledger: "GST payable", debit: 0, credit: gstPayable },
    ...(journalCapital ? [{ id: "t-cap", ledger: "Opening capital", debit: 0, credit: journalCapital }] : []),
  ];
  const drift = roundNu(sumBy(trial, (r) => r.debit) - sumBy(trial, (r) => r.credit));
  if (drift !== 0) trial.push({ id: "t-ret", ledger: "Retained earnings", ...dc(-drift) });
  const trialDebit = sumBy(trial, (r) => r.debit);
  const trialCredit = sumBy(trial, (r) => r.credit);

  const incomeHeads = [
    ...input.folioRevenue.map((r) => ({ id: `rev-${r.head}`, label: r.label, amount: roundNu(r.net) })),
    { id: "pos", label: "Walk-in POS sales", amount: posNet },
    { id: "sc", label: "Service charge", amount: scCollected },
    { id: "gst-out", label: "GST collected (payable to DRC)", amount: gstOut },
    ...bankIncome.map((r) => ({ id: `bank-${r.id}`, label: r.id, amount: r.amount })),
    { id: "receipts", label: "Sundry receipts", amount: receipts },
  ].filter((h) => h.amount !== 0);

  return {
    from: input.from,
    to: input.to,
    salesNet,
    gstOut,
    gstIn,
    gstPayable,
    cogs,
    gross,
    otherIncome,
    opex,
    net,
    cash: roundNu(input.cash),
    bank: roundNu(input.bank),
    receivables: roundNu(input.receivables),
    payables: roundNu(input.payables),
    closingStock: roundNu(input.closingStock),
    pnlRows,
    balanceRows,
    trialRows: trial,
    trialDebit,
    trialCredit,
    trialBalanced: trialDebit === trialCredit,
    incomeHeads,
  };
}

export type HotelBooks = ReturnType<typeof buildHotelBooks>;

/** Double-entry voucher check: at least two lines, each line one-sided, debits = credits > 0. */
export function validateVoucherLines(
  lines: { ledger: string; debit: number; credit: number }[],
): { ok: true; amount: number } | { ok: false; error: string } {
  if (lines.length < 2) return { ok: false, error: "A voucher needs at least two lines" };
  for (const l of lines) {
    if (!l.ledger.trim()) return { ok: false, error: "Every line needs a ledger" };
    const d = roundNu(l.debit);
    const c = roundNu(l.credit);
    if (d < 0 || c < 0) return { ok: false, error: "Amounts cannot be negative" };
    if ((d > 0) === (c > 0)) return { ok: false, error: `${l.ledger}: enter either a debit or a credit` };
  }
  const debit = sumBy(lines, (l) => l.debit);
  const credit = sumBy(lines, (l) => l.credit);
  if (debit !== credit) return { ok: false, error: `Debits Nu ${debit} must equal credits Nu ${credit}` };
  return { ok: true, amount: debit };
}

/** Desk client for /v1/finance/* books and finance.* commands (server truth, no local money). */
import type { AccountGroup, HotelBooks, IncomeMode, IncomeRow, IncomeSummary } from "@hos-v2/domain";
import { apiGet, newIdempotencyKey, runCommandRaw } from "./api";

export type DayBookRow = {
  id: string;
  date: string;
  type: "folio_payment" | "pos_sale" | "purchase" | "expense" | "voucher" | "gst_remit";
  ref: string;
  particulars: string;
  mode: string;
  inflow: number;
  outflow: number;
};

export type SpendRow = {
  head: string;
  department: string;
  accountGroup: AccountGroup;
  amount: number;
  inputGst: number;
};

export type BooksPayload = { ok: true; books: HotelBooks; dayBook: DayBookRow[]; spend: SpendRow[] };
export type IncomePayload = { ok: true; mode: IncomeMode; rows: IncomeRow[]; summary: IncomeSummary };

export type AccountHead = {
  id: string;
  department: string;
  name: string;
  accountGroup: AccountGroup;
  gstHintPct: number;
  sortOrder: number;
  active: boolean;
};

export type ExpenseEntry = {
  id: string;
  occurredOn: string;
  headId: string;
  department: string;
  head: string;
  amount: number;
  tds: number;
  payee: string;
  note: string;
  paymentMode: "cash" | "bank";
  journalNo: string | null;
  createdBy: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

export type VoucherKind = "receipt" | "payment" | "contra" | "journal";

export type VoucherEntry = {
  id: string;
  voucherNo: string;
  kind: VoucherKind;
  voucherDate: string;
  particulars: string;
  amount: number;
  voidedAt: string | null;
  voidReason: string | null;
  lines: { ledger: string; debit: number; credit: number }[];
};

const range = (from: string, to: string) =>
  `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

export function fetchBooks(from: string, to: string): Promise<BooksPayload> {
  return apiGet<BooksPayload>(`/v1/finance/books?${range(from, to)}`);
}

export function fetchIncome(mode: IncomeMode, from: string, to: string): Promise<IncomePayload> {
  return apiGet<IncomePayload>(`/v1/finance/income?mode=${mode}&${range(from, to)}`);
}

export async function fetchHeads(): Promise<AccountHead[]> {
  return (await apiGet<{ ok: true; heads: AccountHead[] }>("/v1/finance/heads")).heads;
}

export async function fetchExpenses(from: string, to: string): Promise<ExpenseEntry[]> {
  return (await apiGet<{ ok: true; expenses: ExpenseEntry[] }>(`/v1/finance/expenses?${range(from, to)}`)).expenses;
}

export async function fetchVouchers(from: string, to: string): Promise<VoucherEntry[]> {
  return (await apiGet<{ ok: true; vouchers: VoucherEntry[] }>(`/v1/finance/vouchers?${range(from, to)}`)).vouchers;
}

export function upsertAccountHead(input: {
  headId?: string;
  department: string;
  name: string;
  accountGroup: AccountGroup;
  gstHintPct: number;
  active?: boolean;
}) {
  return runCommandRaw<{ id: string }>("finance.upsertAccountHead", input);
}

export function createExpense(
  input: {
    occurredOn: string;
    headId: string;
    amount: number;
    tds: number;
    payee: string;
    note: string;
    paymentMode: "cash" | "bank";
    journalNo: string | null;
  },
  idempotencyKey: string,
) {
  return runCommandRaw<{ id: string; replay: boolean }>("finance.createExpense", { ...input, idempotencyKey });
}

export function voidExpense(expenseId: string, reason: string) {
  return runCommandRaw<{ id: string; replay: boolean }>("finance.voidExpense", { expenseId, reason });
}

export function postVoucher(
  input: {
    kind: VoucherKind;
    voucherDate: string;
    particulars: string;
    lines: { ledger: string; debit: number; credit: number }[];
  },
  idempotencyKey: string,
) {
  return runCommandRaw<{ id: string; voucherNo: string; replay: boolean }>("finance.postVoucher", {
    ...input,
    idempotencyKey,
  });
}

export function voidVoucher(voucherId: string, reason: string) {
  return runCommandRaw<{ id: string; replay: boolean }>("finance.voidVoucher", { voucherId, reason });
}

export { newIdempotencyKey };

/** Raw money typing: digits and one dot only, no live commas. */
export function rawAmount(input: string): string {
  const cleaned = input.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  return dot === -1 ? cleaned : cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, "");
}

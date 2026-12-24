import { fillOldestFirst, type PartyAging, type PartyLedgerRow, type SettlementChannel } from "@hos-v2/domain";
import { apiGet, runCommandRaw } from "./api";

export type BillsSide = "receivable" | "payable";

export type DeskPartyRow = {
  partyId: string;
  name: string;
  phone: string | null;
  aging: PartyAging;
  onAccount: number;
  billCount: number;
};

export type PartiesResponse = {
  ok: true;
  side: BillsSide;
  asOf: string;
  rows: DeskPartyRow[];
  totals: PartyAging;
  onAccount: number;
  unassigned: { count: number; pending: number };
};

export type DeskBill = {
  targetId: string;
  refNo: string;
  label: string;
  billDate: string;
  amount: number;
  pending: number;
  status: "unpaid" | "partial" | "paid";
};

export type LedgerResponse = {
  ok: true;
  party: { id: string; name: string; phone: string | null };
  opening: number;
  rows: PartyLedgerRow[];
  closing: number;
  bills: DeskBill[];
  billSummary: {
    unpaid: number;
    partialPaid: number;
    paid: number;
    all: number;
    counts: { total: number; unpaid: number; partial: number; paid: number };
  };
  outstanding: number;
};

export type OpenItem = {
  targetId: string;
  refNo: string;
  label: string;
  billDate: string;
  dueDate: string | null;
  total: number;
  pending: number;
};

export type OpenItemsResponse = {
  ok: true;
  items: OpenItem[];
  outstanding: number;
  onAccount: number;
};

export type VoucherResult = {
  voucherId: string;
  allocated: number;
  onAccount: number;
  allocations: { targetId: string; amount: number }[];
  settlement: {
    folios: {
      folioId: string;
      balance: number;
      lines: {
        id: string;
        folioId: string;
        kind: string;
        description: string;
        netAmount: number;
        scAmount: number;
        gstAmount: number;
        totalAmount: number;
        postedAt: string;
      }[];
    }[];
  } | null;
};

export type SupplierMethod = "cash" | "bank" | "mbob" | "cheque";

export type SupplierRow = {
  id: string;
  name: string;
  phone: string | null;
  payment_terms_days: number;
};

function qs(params: Record<string, string | null | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) u.set(k, v);
  return u.toString();
}

export function fetchBillsParties(side: BillsSide, asOf: string) {
  return apiGet<PartiesResponse>(`/v1/party-ledger/parties?${qs({ side, asOf })}`, { retries: 1 });
}

export function fetchBillsLedger(side: BillsSide, partyId: string, from?: string, to?: string) {
  return apiGet<LedgerResponse>(`/v1/party-ledger/ledger?${qs({ side, partyId, from, to })}`, { retries: 1 });
}

export type PartyVoucherSlip = {
  voucherId: string;
  side: BillsSide;
  voucherNo: string;
  date: string;
  partyName: string;
  partyPhone: string | null;
  paid: number;
  tds: number;
  allocated: number;
  onAccount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  applied: { refNo: string; amount: number }[];
};

export function fetchPartyVoucher(voucherId: string) {
  return apiGet<{ ok: true; voucher: PartyVoucherSlip }>(
    `/v1/party-ledger/voucher?${qs({ voucherId })}`,
    { retries: 1 },
  );
}

export function fetchOpenItems(side: BillsSide, partyId: string) {
  return apiGet<OpenItemsResponse>(
    `/v1/party-ledger/open-items?${qs({ partyType: side === "receivable" ? "agent" : "supplier", partyId })}`,
    { retries: 1 },
  );
}

export function recordAgentReceiptRemote(input: {
  agentId: string;
  amount: number;
  tdsAmount: number;
  channel: SettlementChannel;
  referenceNo: string | null;
  receivedDate: string | null;
  notes: string | null;
  allocations: { targetId: string; amount: number }[];
  idempotencyKey: string;
}) {
  return runCommandRaw<VoucherResult>("agents.recordPayment", { ...input });
}

export function recordSupplierPaymentRemote(input: {
  supplierId: string;
  amount: number;
  method: SupplierMethod;
  referenceNo: string | null;
  paidDate: string | null;
  notes: string | null;
  allocations: { targetId: string; amount: number }[];
  idempotencyKey: string;
}) {
  return runCommandRaw<VoucherResult>("suppliers.recordPayment", { ...input });
}

export function listSuppliersRemote() {
  return runCommandRaw<{ suppliers: SupplierRow[] }>("suppliers.list", {});
}

export function upsertSupplierRemote(input: { name: string; phone?: string | null; paymentTermsDays?: number }) {
  return runCommandRaw<SupplierRow>("suppliers.upsert", {
    name: input.name,
    phone: input.phone ?? null,
    paymentTermsDays: input.paymentTermsDays ?? 0,
  });
}

/** Find an active supplier by name (case-insensitive) or create it. */
export async function ensureSupplierRemote(
  name: string,
): Promise<{ ok: true; supplier: SupplierRow } | { ok: false; error: string }> {
  const clean = name.trim();
  if (!clean) return { ok: false, error: "Supplier name required" };
  const listed = await listSuppliersRemote();
  if (!listed.ok) return listed;
  const hit = listed.data.suppliers.find((s) => s.name.trim().toLowerCase() === clean.toLowerCase());
  if (hit) return { ok: true, supplier: hit };
  const created = await upsertSupplierRemote({ name: clean });
  if (!created.ok) return created;
  return { ok: true, supplier: created.data };
}

export type PartyVoucherRow = {
  id: string;
  voucherDate: string;
  amount: number;
  tdsAmount: number;
  allocated: number;
  onAccount: number;
  method: string;
  referenceNo: string | null;
};

export type PartyOpenItems = OpenItemsResponse & { vouchers: PartyVoucherRow[] };

export async function fetchPartyOpenItems(
  partyType: "agent" | "supplier",
  partyId: string,
): Promise<{ ok: true; data: PartyOpenItems } | { ok: false; error: string }> {
  try {
    const data = await apiGet<PartyOpenItems>(`/v1/party-ledger/open-items?${qs({ partyType, partyId })}`, {
      retries: 1,
    });
    return { ok: true, data };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error("[party-ledger] open items failed", { partyType, partyId, error });
    return { ok: false, error };
  }
}

export const recordAgentReceipt = recordAgentReceiptRemote;
export const recordSupplierPayment = recordSupplierPaymentRemote;

/** Receipt with no bill picks: apply to the agent's open bills oldest first; any rest stays on account. */
export async function recordAgentReceiptOldestFirst(input: {
  agentId: string;
  amount: number;
  channel: SettlementChannel;
  referenceNo: string | null;
  notes: string | null;
  idempotencyKey: string;
}) {
  const open = await fetchPartyOpenItems("agent", input.agentId);
  if (!open.ok) return open;
  const bills = [...open.data.items].sort((a, b) => a.billDate.localeCompare(b.billDate));
  return recordAgentReceiptRemote({
    ...input,
    tdsAmount: 0,
    receivedDate: null,
    allocations: fillOldestFirst(input.amount, bills),
  });
}

export const recordSupplierBill = (input: Parameters<typeof recordSupplierBillRemote>[0]) =>
  recordSupplierBillRemote(input);

export function recordSupplierBillRemote(input: {
  supplierId: string;
  billNo: string;
  billDate: string;
  dueDate: string | null;
  category: string;
  taxable: number;
  gst: number;
  nonTaxable: number;
  idempotencyKey: string;
}) {
  return runCommandRaw<{ id: string; total: number }>("suppliers.recordBill", { ...input });
}

import { apiGet, newIdempotencyKey, runCommandRaw, sessionPropertyId } from "./api";

export type ProcurementBillRow = {
  id: string;
  billNo: string;
  billDate: string;
  supplierName: string;
  category: string;
  taxableBtn: number;
  gstBtn: number;
  nonTaxableBtn: number;
  grandTotalBtn: number;
  paymentMode: string;
  journalNo: string | null;
  status: string;
  lineCount: number;
};

export type ProcurementBillDetail = ProcurementBillRow & {
  lines: Array<{
    id: string;
    itemName: string;
    qty: number;
    unit: string;
    unitCostBtn: number;
    lineTotalBtn: number;
  }>;
};

export async function fetchProcurementBills(from?: string, to?: string): Promise<ProcurementBillRow[]> {
  const qs = new URLSearchParams();
  if (from) qs.set("from", from);
  if (to) qs.set("to", to);
  const suffix = qs.toString() ? `?${qs}` : "";
  const res = await apiGet<{ ok: true; bills: ProcurementBillRow[] }>(`/v1/procurement/bills${suffix}`);
  return res.bills;
}

export async function fetchProcurementBill(id: string): Promise<ProcurementBillDetail> {
  const res = await apiGet<{ ok: true; bill: ProcurementBillDetail }>(`/v1/procurement/bills/${id}`);
  return res.bill;
}

export type ProcurementAdvanceRow = {
  id: string;
  amountBtn: number;
  spentBtn: number;
  changeReturnedBtn: number;
  status: "open" | "reconciled";
  purpose: string;
};

export async function fetchProcurementAdvances(propertyId: string): Promise<ProcurementAdvanceRow[]> {
  const res = await apiGet<{ ok: true; advances: ProcurementAdvanceRow[] }>(
    `/v1/procurement/advances?propertyId=${encodeURIComponent(propertyId)}`,
  );
  return res.advances;
}

export function postProcurementBill(input: {
  billNo: string;
  billDate: string;
  supplierId: string | null;
  supplierName: string;
  category: string;
  taxable: number;
  gst: number;
  nonTaxable: number;
  paymentMode: "cash" | "bank" | "card" | "credit";
  journalNo: string | null;
  advanceId: string | null;
  lines: Array<{
    itemName: string;
    qty: number;
    unit: string;
    unitCostBtn: number;
    skuId: string | null;
    receiveUnit: "carton" | "bottle" | "ea" | "ml" | null;
  }>;
  idempotencyKey: string;
}) {
  return runCommandRaw<{ id: string; replay: boolean; total: number }>("procurement.postBill", input);
}

export function voidProcurementBill(billId: string, reason: string) {
  return runCommandRaw<{ id: string; replay: boolean }>("procurement.voidBill", { billId, reason });
}

export { newIdempotencyKey };

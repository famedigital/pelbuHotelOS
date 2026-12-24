/** Desk client for /v1/gst/* (Bhutan DRC filing). */
import { API_BASE, sessionPropertyId } from "./api";
import { activeBearer } from "./auth-session";

export type GstMonthArchive = {
  periodYm: string;
  fromDay: string;
  toDay: string;
  status: "open" | "reconciled" | "filed";
  netPayableNu: number;
  outputGstNu: number;
  inputGstNu: number;
  rrno: string | null;
  filedAt: string | null;
};

export type GstFilingPayload = {
  ok: true;
  propertyId: string;
  propertyName: string;
  gstRegistered: boolean;
  periodYm: string;
  fromDay: string;
  toDay: string;
  status: "open" | "reconciled" | "filed";
  outputSalesNu: number;
  outputGstNu: number;
  outputExemptNu: number;
  inputPurchaseNu: number;
  inputGstNu: number;
  inputExemptNu: number;
  manualAdjOutputNu: number;
  manualAdjInputNu: number;
  corrections: Array<{
    id: string;
    side: "output" | "input";
    ref: string;
    note: string;
    deltaNu: number;
    at: string;
  }>;
  remittedNu: number;
  remittances: Array<{
    id: string;
    amount_btn: number;
    paid_on: string;
    rrno: string | null;
    reference: string | null;
    note: string | null;
  }>;
  netBeforeRemitNu: number;
  netPayableNu: number;
  remainingNu: number;
  drcGstPaidNu: number;
  bankLines: Array<{
    id: string;
    txnDate: string;
    description: string;
    creditNu: number;
    debitNu: number;
    matchStatus: string;
    matchRef: string;
    remarkCode: string;
    remarkNote: string;
  }>;
  outputRows: Array<{
    id: string;
    day: string;
    ref: string;
    description: string;
    salesNu: number;
    gstNu: number;
  }>;
  inputRows: Array<{
    id: string;
    day: string;
    ref: string;
    supplier: string;
    purchaseNu: number;
    gstNu: number;
    totalNu: number;
  }>;
  monthsArchive: GstMonthArchive[];
  rrno: string | null;
  filedAt: string | null;
  filedBy: string | null;
};

function authHeaders(): HeadersInit {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const bearer = activeBearer();
  if (bearer) h.Authorization = `Bearer ${bearer}`;
  return h;
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

export async function fetchGstFiling(ym?: string): Promise<GstFilingPayload | { ok: false; error: string }> {
  const propertyId = sessionPropertyId();
  const qs = new URLSearchParams({ propertyId });
  if (ym) qs.set("ym", ym);
  const res = await fetch(`${API_BASE}/v1/gst/filing?${qs}`, { headers: authHeaders() });
  const data = await readJson(res);
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.error ?? "GST filing load failed") };
  }
  return data as unknown as GstFilingPayload;
}

export async function saveGstFiling(input: {
  periodYm: string;
  status?: "open" | "reconciled" | "filed";
  manualAdjOutputNu?: number;
  manualAdjInputNu?: number;
  corrections?: GstFilingPayload["corrections"];
  rrno?: string | null;
}): Promise<{ ok: true; status: string; netPayableNu: number; remainingNu: number; rrno: string | null } | { ok: false; error: string }> {
  const res = await fetch(`${API_BASE}/v1/gst/filing/save`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      propertyId: sessionPropertyId(),
      idempotencyKey: crypto.randomUUID(),
      ...input,
    }),
  });
  const data = await readJson(res);
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.error ?? "Save failed") };
  }
  return data as {
    ok: true;
    status: string;
    netPayableNu: number;
    remainingNu: number;
    rrno: string | null;
  };
}

export async function autoMatchGstBank(periodYm: string): Promise<{ ok: true; matched: number } | { ok: false; error: string }> {
  const res = await fetch(`${API_BASE}/v1/gst/filing/auto-match`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ propertyId: sessionPropertyId(), periodYm }),
  });
  const data = await readJson(res);
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.error ?? "Auto-match failed") };
  }
  return { ok: true, matched: Number(data.matched) || 0 };
}

export async function patchGstBankLine(input: {
  lineId: string;
  matchStatus: string;
  matchRef?: string;
  remarkCode?: string;
  remarkNote?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await fetch(`${API_BASE}/v1/gst/filing/bank-line`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ propertyId: sessionPropertyId(), ...input }),
  });
  const data = await readJson(res);
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.error ?? "Patch failed") };
  }
  return { ok: true };
}

export async function postGstRemittance(input: {
  periodYm: string;
  amountBtn: number;
  paidOn: string;
  rrno?: string;
  reference?: string;
  note?: string;
}): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  const res = await fetch(`${API_BASE}/v1/gst/remittance`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      propertyId: sessionPropertyId(),
      idempotencyKey: crypto.randomUUID(),
      ...input,
    }),
  });
  const data = await readJson(res);
  if (!res.ok || data.ok === false) {
    return { ok: false, error: String(data.error ?? "Remittance failed") };
  }
  return { ok: true, id: data.id ? String(data.id) : undefined };
}

export function gstWorkbookCsvUrl(ym: string): string {
  const propertyId = sessionPropertyId();
  return `${API_BASE}/v1/gst/workbook?propertyId=${encodeURIComponent(propertyId)}&ym=${encodeURIComponent(ym)}&format=csv`;
}

export function formatGstNu(n: number): string {
  return (Number(n) || 0).toLocaleString("en-BT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function fyStartYearForYm(ym: string): number {
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 7;
  return m >= 7 ? y : y - 1;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fyMonths(fyStartYear: number): Array<{ ym: string; label: string; dueDay: string }> {
  const list: Array<{ ym: string; label: string; dueDay: string }> = [];
  for (let i = 0; i < 12; i++) {
    const mon0 = (6 + i) % 12;
    const year = mon0 >= 6 ? fyStartYear : fyStartYear + 1;
    const ym = `${year}-${String(mon0 + 1).padStart(2, "0")}`;
    const dueYear = mon0 === 11 ? year + 1 : year;
    const dueMon0 = (mon0 + 1) % 12;
    const dueDay = `${dueYear}-${String(dueMon0 + 1).padStart(2, "0")}-15`;
    list.push({ ym, label: `${MONTH_NAMES[mon0]} ${year}`, dueDay });
  }
  return list;
}

export function currentThimphuYm(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Thimphu" }).format(new Date()).slice(0, 7);
}

export function currentThimphuDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Thimphu" }).format(new Date());
}

/**
 * Pure GST filing math + FY helpers (COPY from GoKora POS; hotel property scope).
 */
import { roundNu } from "./money.js";

export type GstFilingStatus = "open" | "reconciled" | "filed";

export type GstCorrection = {
  id: string;
  side: "output" | "input";
  ref: string;
  note: string;
  deltaNu: number;
  at: string;
};

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Thimphu calendar day YYYY-MM-DD. */
export function thimphuDay(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Thimphu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function thimphuYm(d = new Date()): string {
  return thimphuDay(d).slice(0, 7);
}

/** Bhutan FY starts 1 Jul. */
export function fyStartYearForYm(ym: string): number {
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 7;
  return m >= 7 ? y : y - 1;
}

export function periodBounds(ym: string): { fromDay: string; toDay: string } {
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m || m < 1 || m > 12) {
    throw new Error(`Invalid periodYm: ${ym}`);
  }
  const fromDay = `${ym}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const toDay = `${ym}-${String(last).padStart(2, "0")}`;
  return { fromDay, toDay };
}

export function fyMonths(fyStartYear: number): Array<{
  ym: string;
  label: string;
  dueDay: string;
}> {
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

export function computeNetPayable(input: {
  gstRegistered: boolean;
  outputGstNu: number;
  inputGstNu: number;
  manualAdjOutputNu?: number;
  manualAdjInputNu?: number;
  remittedNu?: number;
}): {
  netBeforeRemitNu: number;
  netPayableNu: number;
  remainingNu: number;
} {
  if (!input.gstRegistered) {
    return { netBeforeRemitNu: 0, netPayableNu: 0, remainingNu: 0 };
  }
  const out = roundNu(
    (Number(input.outputGstNu) || 0) + (Number(input.manualAdjOutputNu) || 0),
  );
  const inn = roundNu(
    (Number(input.inputGstNu) || 0) + (Number(input.manualAdjInputNu) || 0),
  );
  const netBeforeRemitNu = roundNu(out - inn);
  const remitted = roundNu(Number(input.remittedNu) || 0);
  const remainingNu = roundNu(Math.max(0, netBeforeRemitNu - remitted));
  return {
    netBeforeRemitNu,
    netPayableNu: netBeforeRemitNu,
    remainingNu,
  };
}

export function sumCorrections(
  corrections: GstCorrection[],
  side: "output" | "input",
): number {
  return roundNu(
    corrections.filter((c) => c.side === side).reduce((s, c) => s + (Number(c.deltaNu) || 0), 0),
  );
}

/** Aggregate folio line GST for a period (signed amounts already encode voids). */
export function sumFolioOutput(input: {
  gstRegistered: boolean;
  lines: Array<{ netAmount: number; scAmount: number; gstAmount: number; totalAmount: number }>;
}): { outputSalesNu: number; outputGstNu: number; outputExemptNu: number } {
  if (!input.gstRegistered) {
    return { outputSalesNu: 0, outputGstNu: 0, outputExemptNu: 0 };
  }
  let sales = 0;
  let gst = 0;
  let exempt = 0;
  for (const l of input.lines) {
    const g = Number(l.gstAmount) || 0;
    const tot = Number(l.totalAmount) || 0;
    if (Math.abs(g) < 0.005 && tot > 0) {
      exempt = roundNu(exempt + tot);
    } else {
      sales = roundNu(sales + (Number(l.netAmount) || 0) + (Number(l.scAmount) || 0));
      gst = roundNu(gst + g);
    }
  }
  return { outputSalesNu: sales, outputGstNu: gst, outputExemptNu: exempt };
}

export function sumProcurementInput(input: {
  gstRegistered: boolean;
  bills: Array<{
    taxableBtn: number;
    gstBtn: number;
    nonTaxableBtn: number;
    grandTotalBtn: number;
  }>;
}): { inputPurchaseNu: number; inputGstNu: number; inputExemptNu: number } {
  if (!input.gstRegistered) {
    return { inputPurchaseNu: 0, inputGstNu: 0, inputExemptNu: 0 };
  }
  let purchase = 0;
  let gst = 0;
  let exempt = 0;
  for (const b of input.bills) {
    purchase = roundNu(purchase + (Number(b.taxableBtn) || 0));
    gst = roundNu(gst + (Number(b.gstBtn) || 0));
    exempt = roundNu(exempt + (Number(b.nonTaxableBtn) || 0));
  }
  return { inputPurchaseNu: purchase, inputGstNu: gst, inputExemptNu: exempt };
}

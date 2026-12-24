/**
 * Purchase bill maths ported from GoKora `purchase-money.ts` / `purchase-case-lines.ts`:
 * unit → pieces, GST inclusive/exclusive, landed charges spread by line value, RTGS fee GST,
 * and the quick-bill → item-wise allocation rule.
 */
import { FINANCE_GST_RATE, roundNu } from "./money.js";

export type PurchaseUnit = "pcs" | "pkt" | "case" | "bottle" | "kg" | "g" | "l" | "ml";

export type PurchaseGstMode = "inclusive" | "exclusive" | "none";

export type PurchaseLineInput = {
  qty: number;
  unit: PurchaseUnit;
  /** Base pieces per purchase unit (Pkt/Case). 1 for loose units. */
  pcsPerUnit: number;
  /** Cost per purchase unit as printed on the bill. */
  unitCost: number;
};

export function unitNeedsFactor(unit: PurchaseUnit): boolean {
  return unit === "pkt" || unit === "case";
}

/** Base quantity received into stock (pieces, or ml for spirits). */
export function basePiecesFromLine(line: Pick<PurchaseLineInput, "qty" | "unit" | "pcsPerUnit">): number {
  const factor = unitNeedsFactor(line.unit) || line.unit === "bottle" ? Math.max(0, line.pcsPerUnit) : 1;
  return roundQty(line.qty * (factor || 1));
}

export function roundQty(n: number): number {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

export function lineAmount(line: Pick<PurchaseLineInput, "qty" | "unitCost">): number {
  return roundNu(line.qty * line.unitCost);
}

/** Taxable / GST / total for a bill subtotal under the bill's GST mode. */
export function purchaseGst(subtotal: number, mode: PurchaseGstMode, rate = FINANCE_GST_RATE) {
  if (mode === "none") return { taxable: roundNu(subtotal), gst: 0, total: roundNu(subtotal) };
  if (mode === "exclusive") {
    const gst = roundNu(subtotal * rate);
    return { taxable: roundNu(subtotal), gst, total: roundNu(subtotal + gst) };
  }
  const gst = roundNu(subtotal - subtotal / (1 + rate));
  return { taxable: roundNu(subtotal - gst), gst, total: roundNu(subtotal) };
}

export type OtherCharges = {
  clearing?: number;
  loading?: number;
  transport?: number;
  rtgsFee?: number;
};

/** RTGS / bank transfer fee carries 5% GST exclusive (claimable input tax). */
export function rtgsFeeGst(charges: OtherCharges, rate = FINANCE_GST_RATE): number {
  return roundNu(Math.max(0, charges.rtgsFee ?? 0) * rate);
}

export function otherChargesTotal(charges: OtherCharges): number {
  return roundNu(
    Math.max(0, charges.clearing ?? 0) +
      Math.max(0, charges.loading ?? 0) +
      Math.max(0, charges.transport ?? 0) +
      Math.max(0, charges.rtgsFee ?? 0),
  );
}

/**
 * Spread extra charges across lines by value; returns landed cost per base piece.
 * Supplier payable stays the goods total — landed cost only changes shelf cost.
 */
export function allocateLandedCosts(
  lines: PurchaseLineInput[],
  charges: OtherCharges,
): { landedPerPiece: number; extra: number }[] {
  const extraTotal = otherChargesTotal(charges);
  const values = lines.map((l) => lineAmount(l));
  const goods = values.reduce((s, v) => s + v, 0);
  let given = 0;
  return lines.map((l, i) => {
    const isLast = i === lines.length - 1;
    const share = goods > 0 ? (isLast ? roundNu(extraTotal - given) : roundNu((extraTotal * values[i]!) / goods)) : 0;
    given = roundNu(given + share);
    const pcs = basePiecesFromLine(l);
    return {
      extra: share,
      landedPerPiece: pcs > 0 ? Math.round(((values[i]! + share) / pcs) * 10000) / 10000 : 0,
    };
  });
}

/** Quick bill → item-wise: the item lines must account for the whole bill total. */
export function itemizationStatus(
  billTotal: number,
  lineTotals: number[],
): { allocated: number; unallocated: number; complete: boolean; over: boolean } {
  const allocated = roundNu(lineTotals.reduce((s, v) => s + (Number(v) || 0), 0));
  const unallocated = roundNu(billTotal - allocated);
  return { allocated, unallocated, complete: unallocated === 0 && allocated > 0, over: unallocated < 0 };
}

/** Line validation shared by desk and API before Land. */
export function validatePurchaseLines(
  lines: (PurchaseLineInput & { name: string })[],
): { ok: true } | { ok: false; error: string } {
  if (lines.length === 0) return { ok: false, error: "Add at least one item line" };
  for (const [i, l] of lines.entries()) {
    const label = l.name.trim() || `Line ${i + 1}`;
    if (!l.name.trim()) return { ok: false, error: `Line ${i + 1}: item name is required` };
    if (!(l.qty > 0)) return { ok: false, error: `${label}: qty must be more than 0` };
    if (!(l.unitCost >= 0)) return { ok: false, error: `${label}: cost cannot be negative` };
    if ((unitNeedsFactor(l.unit) || l.unit === "bottle") && !(l.pcsPerUnit > 0)) {
      return { ok: false, error: `${label}: enter pieces per ${l.unit}` };
    }
  }
  return { ok: true };
}

/**
 * Single GST truth for Hotel OS (COPY from GoKora POS).
 * Unregistered properties (gst_enabled = false) never invent 5%.
 */

export const DRC_GST_RATE = 0.05;

/** Line / SKU GST % after property registration gate. */
export function effectiveLineGst(skuGstRate: number, shopGstRegistered: boolean): number {
  if (!shopGstRegistered) return 0;
  const n = Number(skuGstRate);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Inclusive extract from a total when GST-registered; else 0. */
export function effectiveOutputGstNu(totalNu: number, shopGstRegistered: boolean): number {
  if (!shopGstRegistered) return 0;
  const total = Number(totalNu) || 0;
  if (!(total > 0)) return 0;
  return Math.round((total - total / (1 + DRC_GST_RATE)) * 100) / 100;
}

/** Prefer recorded gstNu; never invent 5% when unregistered. */
export function billOutputGstNu(
  bill: { gstNu?: number | null; totalNu: number },
  shopGstRegistered: boolean,
): number {
  if (!shopGstRegistered) return 0;
  if (bill.gstNu != null && Number.isFinite(Number(bill.gstNu))) {
    return Math.round(Number(bill.gstNu) * 100) / 100;
  }
  return effectiveOutputGstNu(bill.totalNu, true);
}

export function sumOutputGstNu(
  bills: Array<{ gstNu?: number | null; totalNu: number }>,
  shopGstRegistered: boolean,
): number {
  const sum = bills.reduce((s, b) => s + billOutputGstNu(b, shopGstRegistered), 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Input GST credit estimate from a purchase total when line rates are unknown.
 * Uses inclusive 5/105 extract — prefer recorded gst_btn on procurement bills.
 */
export function effectiveInputGstCreditNu(
  purchaseTotalNu: number,
  shopGstRegistered: boolean,
): number {
  return effectiveOutputGstNu(purchaseTotalNu, shopGstRegistered);
}

export function gstLineLabel(shopGstRegistered: boolean): string {
  return shopGstRegistered ? "5% GST" : "Exempt / Nil (GST Unregistered)";
}

export function gstReceiptBanner(shopGstRegistered: boolean): string {
  return shopGstRegistered
    ? "Kingdom of Bhutan · DRC GST 5%"
    : "Kingdom of Bhutan · GST NIL / UNREGISTERED";
}

export function gstReceiptFoot(shopGstRegistered: boolean): string {
  return shopGstRegistered
    ? "Nu (BTN) · DRC GST 5% · Asia/Thimphu"
    : "Nu (BTN) · GST NIL / UNREGISTERED · Asia/Thimphu";
}

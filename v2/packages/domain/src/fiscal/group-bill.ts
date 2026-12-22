/**
 * Agency master bill rules — tax-policy adjustments, TDS, bulk settlement.
 * Folio lines stay append-only: a policy change posts a delta line, never
 * rewrites posted SC/GST legs. TDS is withheld by the paying agent and is a
 * settlement credit, not a reduction of the taxable invoice.
 */

export const BT_TDS_RATE = 0.02;

/** folio_lines.kind for tax-policy delta lines. */
export const TAX_POLICY_LINE_KIND = "tax_policy";
export const TAX_POLICY_LINE_PREFIX = "Tax policy ·";

/** payments.method for TDS withheld by the agent. */
export const TDS_PAYMENT_METHOD = "tds";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export type FolioTaxPolicy = { scExempt: boolean; gstExempt: boolean };

export type TaxLegLine = {
  kind: string;
  scAmount: number;
  gstAmount: number;
};

export type FolioTaxPolicyPlan = {
  base: { sc: number; gst: number };
  current: { sc: number; gst: number };
  target: { sc: number; gst: number };
  scDelta: number;
  gstDelta: number;
  totalDelta: number;
};

/**
 * Delta needed so posted SC/GST on a folio match the policy.
 * `base` excludes earlier policy lines so turning an exemption off restores
 * the originally posted tax. GST is levied on net + SC, so an SC exemption
 * also removes the GST charged on the SC leg.
 */
export function planFolioTaxPolicyAdjustment(input: {
  lines: TaxLegLine[];
  policy: FolioTaxPolicy;
  gstRate: number;
}): FolioTaxPolicyPlan {
  let baseSc = 0;
  let baseGst = 0;
  let curSc = 0;
  let curGst = 0;
  for (const l of input.lines) {
    const sc = Number.isFinite(l.scAmount) ? l.scAmount : 0;
    const gst = Number.isFinite(l.gstAmount) ? l.gstAmount : 0;
    curSc += sc;
    curGst += gst;
    if (l.kind !== TAX_POLICY_LINE_KIND) {
      baseSc += sc;
      baseGst += gst;
    }
  }
  baseSc = round2(baseSc);
  baseGst = round2(baseGst);
  curSc = round2(curSc);
  curGst = round2(curGst);

  const targetSc = input.policy.scExempt ? 0 : baseSc;
  let targetGst = baseGst;
  if (input.policy.gstExempt) targetGst = 0;
  else if (input.policy.scExempt) {
    targetGst = Math.max(0, round2(baseGst - baseSc * Math.max(0, input.gstRate)));
  }

  const scDelta = round2(targetSc - curSc);
  const gstDelta = round2(targetGst - curGst);
  return {
    base: { sc: baseSc, gst: baseGst },
    current: { sc: curSc, gst: curGst },
    target: { sc: targetSc, gst: targetGst },
    scDelta,
    gstDelta,
    totalDelta: round2(scDelta + gstDelta),
  };
}

export function taxPolicyLineDescription(policy: FolioTaxPolicy): string {
  const parts = [
    policy.scExempt ? "SC exempt" : "SC applied",
    policy.gstExempt ? "GST exempt" : "GST applied",
  ];
  return `${TAX_POLICY_LINE_PREFIX} ${parts.join(" · ")}`;
}

export type AgencyBillSummary = {
  net: number;
  sc: number;
  gst: number;
  gross: number;
  paid: number;
  balance: number;
  tdsBase: number;
  tds: number;
  /** What the agent should remit after withholding TDS on the full bill. */
  expectedRemittance: number;
};

/** TDS base is the consideration before GST (net + SC). */
export function summarizeAgencyBill(input: {
  net: number;
  sc: number;
  gst: number;
  paid: number;
  tdsApplies: boolean;
  tdsRate?: number;
}): AgencyBillSummary {
  const net = round2(input.net);
  const sc = round2(input.sc);
  const gst = round2(input.gst);
  const gross = round2(net + sc + gst);
  const paid = round2(Math.max(0, input.paid));
  const tdsBase = round2(net + sc);
  const rate = input.tdsRate ?? BT_TDS_RATE;
  const tds = input.tdsApplies ? round2(Math.max(0, tdsBase) * rate) : 0;
  return {
    net,
    sc,
    gst,
    gross,
    paid,
    balance: round2(gross - paid),
    tdsBase,
    tds,
    expectedRemittance: Math.max(0, round2(gross - tds - paid)),
  };
}

export const SETTLEMENT_CHANNELS = [
  "Cash",
  "mBoB",
  "mPay",
  "ePay",
  "BNB",
  "HDFC",
  "DK",
  "UPI",
  "Owner",
] as const;
export type SettlementChannel = (typeof SETTLEMENT_CHANNELS)[number];

/** payments.method value per channel — bank rails keep `bank` for recon. */
export function paymentMethodForChannel(channel: SettlementChannel): string {
  switch (channel) {
    case "Cash":
      return "cash";
    case "mBoB":
      return "mbob";
    case "mPay":
      return "mpay";
    case "ePay":
      return "epay";
    case "BNB":
    case "HDFC":
    case "DK":
      return "bank";
    case "UPI":
      return "upi";
    case "Owner":
      return "owner";
  }
}

export type SettlementAllocationInput = {
  folioId: string;
  amount: number;
  /** Open balance on the folio at plan time (server re-reads under lock). */
  balance: number;
};

export type SettlementLinePlan = { folioId: string; cash: number; tds: number; total: number };

/**
 * Split one agent remittance (+ TDS withheld) across folios.
 * Each allocation clears `amount` on its folio; TDS is apportioned pro rata
 * with the rounding remainder on the last line so totals tie to the paisa.
 */
export function planBulkSettlement(input: {
  cashReceived: number;
  tdsAmount: number;
  allocations: SettlementAllocationInput[];
}):
  | { ok: true; lines: SettlementLinePlan[]; total: number }
  | { ok: false; error: string } {
  const cash = round2(input.cashReceived);
  const tds = round2(input.tdsAmount);
  if (!(cash >= 0) || !(tds >= 0)) return { ok: false, error: "SETTLEMENT_AMOUNT_INVALID" };
  const total = round2(cash + tds);
  if (!(total > 0)) return { ok: false, error: "SETTLEMENT_EMPTY" };
  if (input.allocations.length === 0) return { ok: false, error: "SETTLEMENT_NO_ALLOCATIONS" };

  const seen = new Set<string>();
  let allocated = 0;
  for (const a of input.allocations) {
    if (seen.has(a.folioId)) return { ok: false, error: "SETTLEMENT_DUPLICATE_FOLIO" };
    seen.add(a.folioId);
    const amt = round2(a.amount);
    if (!(amt > 0)) return { ok: false, error: "SETTLEMENT_ALLOCATION_INVALID" };
    if (amt > round2(a.balance) + 0.009) {
      return { ok: false, error: "SETTLEMENT_EXCEEDS_FOLIO_BALANCE" };
    }
    allocated += amt;
  }
  allocated = round2(allocated);
  if (Math.abs(allocated - total) > 0.009) {
    return { ok: false, error: "SETTLEMENT_ALLOCATION_MISMATCH" };
  }

  const lines: SettlementLinePlan[] = [];
  let tdsLeft = tds;
  input.allocations.forEach((a, i) => {
    const amt = round2(a.amount);
    const last = i === input.allocations.length - 1;
    const share = last ? tdsLeft : Math.min(tdsLeft, round2((tds * amt) / total));
    tdsLeft = round2(tdsLeft - share);
    lines.push({ folioId: a.folioId, cash: round2(amt - share), tds: share, total: amt });
  });
  if (lines.some((l) => l.cash < -0.009)) {
    return { ok: false, error: "SETTLEMENT_TDS_EXCEEDS_LINE" };
  }
  return { ok: true, lines, total };
}

/** Oldest-first auto allocation for desk prefill; never over-allocates. */
export function allocateOldestFirst(
  total: number,
  folios: { folioId: string; balance: number }[],
): { folioId: string; amount: number }[] {
  let left = round2(total);
  const out: { folioId: string; amount: number }[] = [];
  for (const f of folios) {
    if (left <= 0) break;
    const bal = round2(f.balance);
    if (!(bal > 0)) continue;
    const amt = Math.min(bal, left);
    out.push({ folioId: f.folioId, amount: amt });
    left = round2(left - amt);
  }
  return out;
}

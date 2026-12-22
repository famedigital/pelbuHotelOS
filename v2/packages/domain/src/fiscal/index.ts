/**
 * Sealed fiscal documents (RRCO / DRC GST) — pure rules.
 * TAX INVOICE amounts are immutable after issue; settlement is separate;
 * voids stay in the sales register; night audit never seals or settles.
 */

import { formatInv, formatPsbn } from "../numbering/index.js";

export * from "./group-bill.js";
export * from "./bill-allocate.js";
export * from "./party-aging.js";

export type FiscalDocKind = "PSBN" | "INV" | "RCP" | "ADJUSTMENT_NOTE";
export type FiscalLifecycleStatus = "issued" | "void" | "superseded";
export type SettlementStatus = "unpaid" | "partial" | "paid";

export type SealedFiscalDoc = {
  id: string;
  propertyId: string;
  folioId: string | null;
  kind: FiscalDocKind;
  docNo: string;
  /** Lifecycle — never rewrite amount after issue. */
  status: FiscalLifecycleStatus;
  /** Collection state — independent of GST sales. */
  settlementStatus: SettlementStatus;
  /** Sealed taxable consideration (BTN). */
  amount: number;
  party: string;
  partyType: "guest" | "agent";
  guestName?: string;
  stayRef?: string;
  bookingId?: string;
  at: string;
  paidAt?: string;
  voidReason?: string;
  supersededById?: string;
  /** Linked money receipt when settled. */
  rcpDocNo?: string;
  externalRef?: string;
  tender?: string;
};

export type GstSalesRow = {
  id: string;
  date: string;
  docNo: string;
  kind: FiscalDocKind;
  party: string;
  /** Gross sealed amount (always shown, including voids). */
  amount: number;
  /** Contribution to net taxable sales (0 when void/superseded). */
  netSales: number;
  lifecycle: FiscalLifecycleStatus;
  settlement: SettlementStatus;
  voided: boolean;
};

/** Money receipt: RCP-YYYY-##### */
export function formatRcp(seq: number, year = new Date().getFullYear()): string {
  const n = String(Math.max(1, Math.trunc(seq))).padStart(5, "0");
  return `RCP-${year}-${n}`;
}

export function sequenceKindForFiscal(kind: "PSBN" | "INV" | "RCP"): string {
  if (kind === "PSBN") return "psbn";
  if (kind === "RCP") return "rcp";
  return "invoice";
}

export function formatFiscalDocNo(
  kind: "PSBN" | "INV" | "RCP",
  seq: number,
  year = new Date().getFullYear(),
): string {
  if (kind === "PSBN") return formatPsbn(seq, year);
  if (kind === "RCP") return formatRcp(seq, year);
  return formatInv(seq, year);
}

/**
 * GST / RRCO sales register — fiscal docs only.
 * Includes voids (netSales 0) so canonical order is visible.
 * Excludes RCP (collections, not supplies).
 */
export function buildGstSalesRows(
  docs: SealedFiscalDoc[],
  filter?: { from?: string; to?: string },
): GstSalesRow[] {
  const rows: GstSalesRow[] = [];
  for (const d of docs) {
    if (d.kind === "RCP") continue;
    const date = d.at.slice(0, 10);
    if (filter?.from && date < filter.from) continue;
    if (filter?.to && date > filter.to) continue;
    const voided = d.status === "void" || d.status === "superseded";
    rows.push({
      id: d.id,
      date,
      docNo: d.docNo,
      kind: d.kind,
      party: d.party,
      amount: d.amount,
      netSales: voided ? 0 : d.amount,
      lifecycle: d.status,
      settlement: d.settlementStatus,
      voided,
    });
  }
  return rows.sort(
    (a, b) => a.docNo.localeCompare(b.docNo) || a.date.localeCompare(b.date),
  );
}

export function sumNetGstSales(rows: GstSalesRow[]): number {
  return Math.round(rows.reduce((s, r) => s + r.netSales, 0) * 100) / 100;
}

/** Settlement never mutates sealed amount. */
export function applySettlementPayment(
  doc: SealedFiscalDoc,
  input: {
    payAmount: number;
    tender: string;
    externalRef?: string;
    rcpDocNo: string;
    paidAt?: string;
  },
):
  | { ok: true; doc: SealedFiscalDoc }
  | { ok: false; error: string } {
  if (doc.status !== "issued") {
    return { ok: false, error: "ONLY_ISSUED_DOCS_CAN_BE_SETTLED" };
  }
  if (doc.kind === "RCP" || doc.kind === "ADJUSTMENT_NOTE") {
    return { ok: false, error: "NOT_A_TAX_INVOICE" };
  }
  const pay = Math.round(input.payAmount * 100) / 100;
  if (!(pay > 0)) return { ok: false, error: "PAYMENT_AMOUNT_INVALID" };
  if (pay > doc.amount + 0.009) {
    return { ok: false, error: "PAYMENT_EXCEEDS_INVOICE" };
  }
  const fullyPaid = pay >= doc.amount - 0.009;
  return {
    ok: true,
    doc: {
      ...doc,
      amount: doc.amount,
      settlementStatus: fullyPaid ? "paid" : "partial",
      paidAt: fullyPaid ? (input.paidAt ?? new Date().toISOString()) : doc.paidAt,
      rcpDocNo: input.rcpDocNo,
      externalRef: input.externalRef ?? doc.externalRef,
      tender: input.tender,
    },
  };
}

export function voidSealedFiscalDoc(
  doc: SealedFiscalDoc,
  reason: string,
): { ok: true; doc: SealedFiscalDoc } | { ok: false; error: string } {
  if (doc.status !== "issued") {
    return { ok: false, error: "ONLY_ISSUED_DOCS_CAN_BE_VOIDED" };
  }
  if (doc.kind === "RCP") {
    return { ok: false, error: "CANNOT_VOID_RECEIPT_USE_REVERSAL" };
  }
  const trimmed = reason.trim();
  if (trimmed.length < 2) return { ok: false, error: "VOID_REASON_REQUIRED" };
  return {
    ok: true,
    doc: {
      ...doc,
      status: "void",
      voidReason: trimmed,
      amount: doc.amount,
    },
  };
}

export function reissueAfterVoid(
  voided: SealedFiscalDoc,
  next: { id: string; docNo: string; at?: string },
):
  | { ok: true; superseded: SealedFiscalDoc; reissued: SealedFiscalDoc }
  | { ok: false; error: string } {
  if (voided.status !== "void") {
    return { ok: false, error: "REISSUE_REQUIRES_VOIDED_DOC" };
  }
  if (voided.kind !== "INV" && voided.kind !== "PSBN") {
    return { ok: false, error: "REISSUE_TAX_INVOICE_ONLY" };
  }
  const superseded: SealedFiscalDoc = {
    ...voided,
    status: "superseded",
    supersededById: next.id,
    amount: voided.amount,
  };
  const reissued: SealedFiscalDoc = {
    ...voided,
    id: next.id,
    docNo: next.docNo,
    status: "issued",
    settlementStatus: "unpaid",
    at: next.at ?? new Date().toISOString(),
    voidReason: undefined,
    supersededById: undefined,
    paidAt: undefined,
    rcpDocNo: undefined,
    externalRef: undefined,
    tender: undefined,
    amount: voided.amount,
  };
  return { ok: true, superseded, reissued };
}

/**
 * Night audit must never issue INV or flip settlement.
 * Call sites pass a flag bag from the audit command result.
 */
export function assertNightAuditFiscalBoundary(audit: {
  issuedFiscalDocs?: number;
  markedFiscalPaid?: number;
  mutatedFiscalAmounts?: number;
}): { ok: true } | { ok: false; error: string } {
  if ((audit.issuedFiscalDocs ?? 0) > 0) {
    return { ok: false, error: "NIGHT_AUDIT_MUST_NOT_ISSUE_FISCAL" };
  }
  if ((audit.markedFiscalPaid ?? 0) > 0) {
    return { ok: false, error: "NIGHT_AUDIT_MUST_NOT_MARK_PAID" };
  }
  if ((audit.mutatedFiscalAmounts ?? 0) > 0) {
    return { ok: false, error: "NIGHT_AUDIT_MUST_NOT_MUTATE_FISCAL" };
  }
  return { ok: true };
}

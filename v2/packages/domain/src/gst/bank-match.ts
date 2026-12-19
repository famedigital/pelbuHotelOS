/**
 * GST bank auto-match — COPY from GoKora POS.
 * Credits → sales (Matched / Split / Manual / Other).
 * Debits → purchases / DRC / personal heuristics.
 */
import { roundNu } from "./money.js";

export type GstMatchStatus = "unmatched" | "matched" | "split" | "manual" | "other";

export type GstRemarkCode =
  | "sale_qr"
  | "cash_sale"
  | "credit_settlement"
  | "supplier_pay"
  | "drc_gst"
  | "transport"
  | "app_tools"
  | "personal"
  | "atm_transfer"
  | "split"
  | "other"
  | "";

export const GST_REMARK_PRESETS: Array<{ code: GstRemarkCode; label: string }> = [
  { code: "sale_qr", label: "Sale QR" },
  { code: "cash_sale", label: "Cash sale" },
  { code: "credit_settlement", label: "Credit settlement" },
  { code: "supplier_pay", label: "Supplier pay" },
  { code: "drc_gst", label: "DRC GST" },
  { code: "transport", label: "Transport" },
  { code: "app_tools", label: "App / tools" },
  { code: "personal", label: "Personal" },
  { code: "atm_transfer", label: "ATM / transfer" },
  { code: "split", label: "Split" },
  { code: "other", label: "Other" },
];

export type MatchableSale = {
  id: string;
  day: string;
  serial: string;
  totalNu: number;
  partyName: string;
  journalRefs: string[];
  mop: string;
};

export type MatchablePurchase = {
  id: string;
  day: string;
  ref: string;
  totalNu: number;
  supplier: string;
};

export type MatchableBankLine = {
  id: string;
  txnDate: string;
  description: string;
  creditNu: number;
  debitNu: number;
  category: string;
};

export type BankLineMatchResult = {
  id: string;
  matchStatus: GstMatchStatus;
  matchRef: string;
  remarkCode: GstRemarkCode;
  matchMethod: string;
};

function norm(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function extractJournalHints(description: string): string[] {
  const d = String(description || "");
  const out: string[] = [];
  const m126 = d.match(/\b126-\d{6,}\b/g);
  if (m126) out.push(...m126);
  const mLong = d.match(/\b\d{12,}\b/g);
  if (mLong) out.push(...mLong);
  return [...new Set(out.map((x) => x.trim()).filter(Boolean))];
}

export function isAtmOrNonSaleCredit(description: string): boolean {
  const d = norm(description);
  return (
    /\batm\b/.test(d) ||
    /\batm trf\b/.test(d) ||
    /\bself\b/.test(d) ||
    /\binterest\b/.test(d) ||
    /\bsalary\b/.test(d) ||
    /\bmusic class\b/.test(d)
  );
}

export function isDrcGstDebit(description: string, category: string): boolean {
  const d = norm(`${description} ${category}`);
  return (
    /\bdrc\b/.test(d) ||
    /\brevenue and customs\b/.test(d) ||
    /\bdepartment of revenue\b/.test(d) ||
    (/\bgst\b/.test(d) && /\b(paid|remit|payment|customs)\b/.test(d)) ||
    norm(category).includes("gst")
  );
}

export function classifyDebitRemark(description: string, category: string): GstRemarkCode {
  if (isDrcGstDebit(description, category)) return "drc_gst";
  const d = norm(`${description} ${category}`);
  if (/\bpersonal\b|\bmusic\b|\bsalary\b/.test(d)) return "personal";
  if (/\btransport\b|\bfreight\b/.test(d)) return "transport";
  if (/\blaptop\b|\bprinter\b|\bkora\b|\binnovates\b|\bzamling\b|\bapp\b/.test(d)) {
    return "app_tools";
  }
  if (/\bnatshog\b|\bdorji\b|\bom tshong\b|\bsupplier\b|\bpurchase\b/.test(d)) {
    return "supplier_pay";
  }
  return "other";
}

function dayClose(a: string, b: string, windowDays = 3): boolean {
  const ta = Date.parse(`${a}T12:00:00+06:00`);
  const tb = Date.parse(`${b}T12:00:00+06:00`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return false;
  return Math.abs(ta - tb) <= windowDays * 86_400_000;
}

function amountClose(a: number, b: number, tol = 2): boolean {
  return Math.abs(roundNu(a) - roundNu(b)) <= tol;
}

function nameOverlap(desc: string, party: string): boolean {
  const p = norm(party);
  if (p.length < 4) return false;
  const d = norm(desc);
  const tokens = p.split(" ").filter((t) => t.length >= 4);
  if (!tokens.length) return d.includes(p.slice(0, 8));
  return tokens.some((t) => d.includes(t));
}

export function autoMatchBankLines(input: {
  lines: MatchableBankLine[];
  sales: MatchableSale[];
  purchases: MatchablePurchase[];
}): BankLineMatchResult[] {
  const usedSales = new Set<string>();
  const usedPurchases = new Set<string>();
  const saleRemain = new Map<string, number>();
  for (const s of input.sales) saleRemain.set(s.id, roundNu(s.totalNu));

  const results: BankLineMatchResult[] = [];

  for (const line of input.lines) {
    if (line.creditNu > 0 && !(line.debitNu > 0)) {
      results.push(matchCredit(line, input.sales, usedSales, saleRemain));
      continue;
    }
    if (line.debitNu > 0) {
      results.push(matchDebit(line, input.purchases, usedPurchases));
      continue;
    }
    results.push({
      id: line.id,
      matchStatus: "unmatched",
      matchRef: "",
      remarkCode: "other",
      matchMethod: "empty",
    });
  }
  return results;
}

function matchCredit(
  line: MatchableBankLine,
  sales: MatchableSale[],
  usedSales: Set<string>,
  saleRemain: Map<string, number>,
): BankLineMatchResult {
  if (isAtmOrNonSaleCredit(line.description)) {
    return {
      id: line.id,
      matchStatus: "other",
      matchRef: "",
      remarkCode: "atm_transfer",
      matchMethod: "atm_heuristic",
    };
  }

  const hints = extractJournalHints(line.description);
  for (const s of sales) {
    if (usedSales.has(s.id)) continue;
    const hit = s.journalRefs.some((j) =>
      hints.some((h) => norm(j).includes(norm(h)) || norm(h).includes(norm(j))),
    );
    if (!hit) continue;
    usedSales.add(s.id);
    saleRemain.set(s.id, 0);
    return {
      id: line.id,
      matchStatus: "matched",
      matchRef: s.id,
      remarkCode: "sale_qr",
      matchMethod: "journal",
    };
  }

  for (const s of sales) {
    if (usedSales.has(s.id)) continue;
    if (!amountClose(line.creditNu, s.totalNu)) continue;
    if (!dayClose(line.txnDate, s.day, 5)) continue;
    usedSales.add(s.id);
    saleRemain.set(s.id, 0);
    return {
      id: line.id,
      matchStatus: "matched",
      matchRef: s.id,
      remarkCode: s.mop === "cash" ? "cash_sale" : "sale_qr",
      matchMethod: "amount_date",
    };
  }

  for (const s of sales) {
    if (usedSales.has(s.id)) continue;
    if (!nameOverlap(line.description, s.partyName)) continue;
    if (!amountClose(line.creditNu, s.totalNu, 50)) continue;
    usedSales.add(s.id);
    saleRemain.set(s.id, 0);
    return {
      id: line.id,
      matchStatus: "matched",
      matchRef: s.id,
      remarkCode: "sale_qr",
      matchMethod: "name_amount",
    };
  }

  for (const s of sales) {
    const rem = saleRemain.get(s.id) ?? 0;
    if (!(rem > 0) || usedSales.has(s.id)) continue;
    if (line.creditNu + 0.01 >= rem) continue;
    if (!dayClose(line.txnDate, s.day, 14) && !nameOverlap(line.description, s.partyName)) {
      continue;
    }
    if (line.creditNu < 50) continue;
    const next = roundNu(rem - line.creditNu);
    saleRemain.set(s.id, next);
    if (next <= 2) usedSales.add(s.id);
    return {
      id: line.id,
      matchStatus: "split",
      matchRef: s.id,
      remarkCode: "split",
      matchMethod: "split_partial",
    };
  }

  return {
    id: line.id,
    matchStatus: "manual",
    matchRef: "",
    remarkCode: "sale_qr",
    matchMethod: "manual_fallback",
  };
}

function matchDebit(
  line: MatchableBankLine,
  purchases: MatchablePurchase[],
  usedPurchases: Set<string>,
): BankLineMatchResult {
  if (isDrcGstDebit(line.description, line.category)) {
    return {
      id: line.id,
      matchStatus: "other",
      matchRef: "drc_gst",
      remarkCode: "drc_gst",
      matchMethod: "drc_heuristic",
    };
  }

  const remark = classifyDebitRemark(line.description, line.category);
  if (remark === "personal" || remark === "app_tools" || remark === "transport") {
    return {
      id: line.id,
      matchStatus: "other",
      matchRef: "",
      remarkCode: remark,
      matchMethod: "category_heuristic",
    };
  }

  for (const p of purchases) {
    if (usedPurchases.has(p.id)) continue;
    if (!amountClose(line.debitNu, p.totalNu, 100)) continue;
    if (!dayClose(line.txnDate, p.day, 10) && !nameOverlap(line.description, p.supplier)) {
      continue;
    }
    usedPurchases.add(p.id);
    return {
      id: line.id,
      matchStatus: "matched",
      matchRef: p.id,
      remarkCode: "supplier_pay",
      matchMethod: "amount_name",
    };
  }

  return {
    id: line.id,
    matchStatus: "unmatched",
    matchRef: "",
    remarkCode: remark === "supplier_pay" ? "supplier_pay" : "other",
    matchMethod: "unmatched",
  };
}

export function scoreboardFromMatches(
  lines: Array<{ id: string; creditNu: number; debitNu: number }>,
  matches: BankLineMatchResult[],
): {
  credits: Record<GstMatchStatus, { n: number; nu: number }>;
  debitsMatchedNu: number;
  debitsUnmatchedNu: number;
  drcGstPaidNu: number;
} {
  const credits: Record<GstMatchStatus, { n: number; nu: number }> = {
    unmatched: { n: 0, nu: 0 },
    matched: { n: 0, nu: 0 },
    split: { n: 0, nu: 0 },
    manual: { n: 0, nu: 0 },
    other: { n: 0, nu: 0 },
  };
  let debitsMatchedNu = 0;
  let debitsUnmatchedNu = 0;
  let drcGstPaidNu = 0;
  const byId = new Map(matches.map((m) => [m.id, m]));
  for (const line of lines) {
    const m = byId.get(line.id);
    if (!m) continue;
    if (line.creditNu > 0) {
      credits[m.matchStatus].n += 1;
      credits[m.matchStatus].nu = roundNu(credits[m.matchStatus].nu + line.creditNu);
    }
    if (line.debitNu > 0) {
      if (m.remarkCode === "drc_gst") drcGstPaidNu = roundNu(drcGstPaidNu + line.debitNu);
      if (m.matchStatus === "matched") debitsMatchedNu = roundNu(debitsMatchedNu + line.debitNu);
      else debitsUnmatchedNu = roundNu(debitsUnmatchedNu + line.debitNu);
    }
  }
  return { credits, debitsMatchedNu, debitsUnmatchedNu, drcGstPaidNu };
}

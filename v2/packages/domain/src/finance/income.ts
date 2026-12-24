import { roundNu } from "./money.js";

export type IncomeMode = "folio" | "tax_invoice";

/** Folio line kinds that are revenue. Payments, deposits and migrated opening balances are not. */
export const FOLIO_REVENUE_KINDS = ["room", "fb", "laundry", "extra", "minibar", "service", "adjustment"] as const;
const NON_REVENUE_KINDS = new Set(["payment", "deposit", "opening_balance", "refund", "transfer"]);

export type IncomeHead = "rooms" | "fnb" | "laundry" | "other";

export function folioKindIsRevenue(kind: string): boolean {
  return !NON_REVENUE_KINDS.has(kind.trim().toLowerCase());
}

export function folioKindHead(kind: string): IncomeHead {
  const k = kind.trim().toLowerCase();
  if (k === "room") return "rooms";
  if (k === "fb" || k === "minibar") return "fnb";
  if (k === "laundry") return "laundry";
  return "other";
}

export const INCOME_HEAD_LABEL: Record<IncomeHead, string> = {
  rooms: "Room revenue",
  fnb: "Food & beverage",
  laundry: "Laundry",
  other: "Extras & adjustments",
};

export type FolioIncomeSource = {
  lineId: string;
  postedAt: string;
  kind: string;
  description: string;
  net: number;
  sc: number;
  gst: number;
  total: number;
  confirmationNo: string | null;
  guestName: string | null;
  roomNumber: string | null;
  payer: string;
  invoiced: boolean;
};

export type TaxInvoiceIncomeSource = {
  docId: string;
  docNo: string;
  kind: string;
  status: string;
  issuedAt: string;
  amount: number;
  settlementStatus: string | null;
  paidAmount: number;
  party: string | null;
  guestName: string | null;
  stayRef: string | null;
  supersededBy: string | null;
};

export type IncomeRow = {
  id: string;
  date: string;
  ref: string;
  head: IncomeHead;
  description: string;
  party: string;
  net: number;
  sc: number;
  gst: number;
  total: number;
  paid: number;
  open: number;
  status: "paid" | "partial" | "unpaid" | "posted" | "not_invoiced";
};

export type IncomeSummary = {
  mode: IncomeMode;
  count: number;
  net: number;
  sc: number;
  gst: number;
  total: number;
  paid: number;
  open: number;
  byHead: { head: IncomeHead; label: string; total: number }[];
  byMonth: { ym: string; total: number }[];
};

/** Folio view: every revenue line posted in the period (reversals net out), invoiced or not. */
export function buildFolioIncomeRows(lines: FolioIncomeSource[]): IncomeRow[] {
  return lines
    .filter((l) => folioKindIsRevenue(l.kind))
    .map((l) => ({
      id: l.lineId,
      date: l.postedAt.slice(0, 10),
      ref: l.confirmationNo ?? "",
      head: folioKindHead(l.kind),
      description: [l.roomNumber ? `Rm ${l.roomNumber}` : "", l.description].filter(Boolean).join(" · "),
      party: l.guestName ?? l.payer,
      net: roundNu(l.net),
      sc: roundNu(l.sc),
      gst: roundNu(l.gst),
      total: roundNu(l.total),
      paid: 0,
      open: 0,
      status: l.invoiced ? ("posted" as const) : ("not_invoiced" as const),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
}

/** Tax invoice view: issued INV/PSBN only; void and superseded documents are excluded. */
export function buildTaxInvoiceIncomeRows(docs: TaxInvoiceIncomeSource[]): IncomeRow[] {
  return docs
    .filter((d) => (d.kind === "INV" || d.kind === "PSBN") && d.status === "issued" && !d.supersededBy)
    .map((d) => {
      const total = roundNu(d.amount);
      const settled = d.settlementStatus === "paid" || d.settlementStatus === "settled";
      const paid = roundNu(Math.min(total, settled ? total : Math.max(0, d.paidAmount)));
      const open = roundNu(total - paid);
      const gst = roundNu(total - total / 1.05);
      return {
        id: d.docId,
        date: d.issuedAt.slice(0, 10),
        ref: d.docNo,
        head: (d.kind === "PSBN" ? "fnb" : "rooms") as IncomeHead,
        description: [d.kind, d.stayRef].filter(Boolean).join(" · "),
        party: d.party ?? d.guestName ?? "",
        net: roundNu(total - gst),
        sc: 0,
        gst,
        total,
        paid,
        open,
        status: open <= 0 ? ("paid" as const) : paid > 0 ? ("partial" as const) : ("unpaid" as const),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
}

export function summarizeIncome(mode: IncomeMode, rows: IncomeRow[]): IncomeSummary {
  const sum = (f: (r: IncomeRow) => number) => roundNu(rows.reduce((s, r) => s + f(r), 0));
  const heads = new Map<IncomeHead, number>();
  const months = new Map<string, number>();
  for (const r of rows) {
    heads.set(r.head, roundNu((heads.get(r.head) ?? 0) + r.total));
    const ym = r.date.slice(0, 7);
    months.set(ym, roundNu((months.get(ym) ?? 0) + r.total));
  }
  return {
    mode,
    count: rows.length,
    net: sum((r) => r.net),
    sc: sum((r) => r.sc),
    gst: sum((r) => r.gst),
    total: sum((r) => r.total),
    paid: sum((r) => r.paid),
    open: sum((r) => r.open),
    byHead: [...heads.entries()]
      .map(([head, total]) => ({ head, label: INCOME_HEAD_LABEL[head], total }))
      .sort((a, b) => b.total - a.total),
    byMonth: [...months.entries()].map(([ym, total]) => ({ ym, total })).sort((a, b) => a.ym.localeCompare(b.ym)),
  };
}

import { roundNu } from "./money.js";

export type IncomeMode = "folio" | "tax_invoice";

/** Folio line kinds that are revenue. Payments, deposits and migrated opening balances are not. */
export const FOLIO_REVENUE_KINDS = ["room", "fb", "laundry", "extra", "minibar", "service", "adjustment"] as const;
const NON_REVENUE_KINDS = new Set(["payment", "deposit", "opening_balance", "refund", "transfer"]);

export type IncomeHead = "rooms" | "fnb" | "laundry" | "other";

/** Department buckets for Finance → Income filters. `other` is visible on All only. */
export type IncomeDept = "rooms" | "cafe" | "food" | "bar" | "conference" | "laundry" | "spa" | "other";

export const INCOME_FILTER_DEPTS = ["rooms", "cafe", "food", "bar", "conference", "laundry", "spa"] as const;
export type IncomeFilterDept = (typeof INCOME_FILTER_DEPTS)[number];

export const INCOME_DEPT_LABEL: Record<IncomeDept, string> = {
  rooms: "Rooms",
  cafe: "Cafe",
  food: "Food",
  bar: "Bar",
  conference: "Conference",
  laundry: "Laundry",
  spa: "Spa",
  other: "Other",
};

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

export function incomeDeptHead(dept: IncomeDept): IncomeHead {
  if (dept === "rooms") return "rooms";
  if (dept === "laundry") return "laundry";
  if (dept === "other") return "other";
  return "fnb";
}

export function parseIncomeDept(raw: string | null | undefined): IncomeFilterDept | "all" {
  const v = (raw ?? "").trim().toLowerCase();
  return (INCOME_FILTER_DEPTS as readonly string[]).includes(v) ? (v as IncomeFilterDept) : "all";
}

/** Use the API department when present; otherwise recover one from head + description. */
export function resolveIncomeDept(row: {
  dept?: IncomeDept | string | null;
  head?: IncomeHead | string | null;
  description?: string | null;
}): IncomeDept {
  const given = (row.dept ?? "").trim().toLowerCase();
  if (given && given in INCOME_DEPT_LABEL) return given as IncomeDept;
  const description = row.description ?? "";
  const head = (row.head ?? "").trim().toLowerCase();
  const classified = classifyIncomeDept({
    kind: head === "rooms" ? "room" : head === "laundry" ? "laundry" : head === "fnb" ? "fb" : undefined,
    description,
    name: description,
  });
  if (classified !== "other") return classified;
  if (head === "rooms" || /^inv\b/i.test(description)) return "rooms";
  if (head === "laundry") return "laundry";
  if (head === "fnb" || /^psbn\b/i.test(description) || /^inv-pos\b/i.test(description)) return "food";
  return "other";
}

export type IncomeClassifyInput = {
  kind?: string | null;
  description?: string | null;
  name?: string | null;
  category?: string | null;
  station?: string | null;
  outletLabel?: string | null;
};

const SPA_RE = /\b(spa|massage|wellness|facial)\b/;
const CONFERENCE_RE = /\b(banquet|conference|function|beo|hall)\b/;
const CAFE_RE = /\b(cafe|café|coffee|tea|latte|espresso|cappuccino|mocha|pastry|bakery|croissant)\b/;
const BAR_RE = /\b(bar|beer|wine|whisky|whiskey|vodka|rum|gin|cocktail|ara|spirit|peg)\b/;
const MEAL_PLAN_RE = /\bmeal plan\b/;
const EXTRA_BED_RE = /\bextra bed\b/;
const REVERSAL_RE = /^Reversal · (.+?)(?: · [^·]*)?$/;

function blobOf(input: IncomeClassifyInput): string {
  return `${input.category ?? ""} ${input.station ?? ""} ${input.outletLabel ?? ""} ${input.name ?? ""} ${input.description ?? ""}`.toLowerCase();
}

/** Item identity without outlet, so a mixed Cafe/Bar till still splits food vs drinks. */
function itemBlobOf(input: IncomeClassifyInput): string {
  return `${input.category ?? ""} ${input.station ?? ""} ${input.name ?? ""} ${input.description ?? ""}`.toLowerCase();
}

/** Original charge text for a reversal so the credit nets in the same department. */
export function incomeClassifyDescription(kind: string, description: string): string {
  if (kind.trim().toLowerCase() !== "adjustment") return description;
  if (!description.startsWith("Reversal · ")) {
    const m = REVERSAL_RE.exec(description);
    return m ? m[1]! : description;
  }
  const rest = description.slice("Reversal · ".length);
  const cut = rest.lastIndexOf(" · ");
  return cut >= 0 ? rest.slice(0, cut) : rest;
}

/**
 * Department for one income line or POS item. First match wins:
 * spa → conference → cafe → bar → laundry → rooms → food → other.
 * Minibar and non-F&B extras stay `other` (All only).
 */
export function classifyIncomeDept(input: IncomeClassifyInput): IncomeDept {
  const kind = (input.kind ?? "").trim().toLowerCase();
  const description = incomeClassifyDescription(kind, input.description ?? "");
  const category = (input.category ?? "").trim().toLowerCase();
  const station = (input.station ?? "").trim().toLowerCase();
  const outlet = (input.outletLabel ?? "").trim().toLowerCase();
  const blob = blobOf({ ...input, description });
  const itemBlob = itemBlobOf({ ...input, description });

  if (category === "spa" || outlet === "spa" || SPA_RE.test(blob)) return "spa";
  if (category === "banquet" || outlet === "banquet" || CONFERENCE_RE.test(blob)) return "conference";
  if (
    category === "cafe" ||
    category === "pastry" ||
    category === "bakery" ||
    CAFE_RE.test(itemBlob)
  ) {
    return "cafe";
  }
  if (station === "bar" || category === "bar" || BAR_RE.test(itemBlob)) return "bar";
  if (kind === "laundry" || /\blaundry\b/.test(blob)) return "laundry";
  const desc = description.trim().toLowerCase();
  if (kind === "room" || kind === "extra_bed" || EXTRA_BED_RE.test(blob)) return "rooms";
  if (
    (!kind || kind === "adjustment") &&
    (/^night audit room\b/.test(desc) || (/^room\b/.test(desc) && !/^room service\b/.test(desc)))
  ) {
    return "rooms";
  }
  if (
    category === "restaurant" ||
    category === "room_service" ||
    outlet === "restaurant" ||
    outlet === "room_service" ||
    MEAL_PLAN_RE.test(blob) ||
    /\b(f&b|food|restaurant|room service|kot)\b/.test(itemBlob)
  ) {
    return "food";
  }
  if (outlet === "cafe" || outlet === "pastry" || outlet === "bakery") return "cafe";
  if (outlet === "bar") return "bar";
  if (kind === "fb") return "food";
  return "other";
}

export type IncomeMoney = { net: number; sc: number; gst: number; total: number };

export type PosIncomeItem = {
  name: string;
  category?: string | null;
  station?: string | null;
  outletLabel?: string | null;
  lineNet: number;
  voided?: boolean;
};

/** Walk-in share of a settled POS bill. Room-charged amount is already on a folio. */
export function walkInPosWeight(totalAmount: number, roomPaid: number): number {
  const total = Number(totalAmount) || 0;
  if (!(total > 0)) return 1;
  return Math.max(0, 1 - (Number(roomPaid) || 0) / total);
}

export function scaleIncomeMoney(money: IncomeMoney, weight: number): IncomeMoney {
  const w = Number(weight) || 0;
  return {
    net: roundNu(money.net * w),
    sc: roundNu(money.sc * w),
    gst: roundNu(money.gst * w),
    total: roundNu(money.total * w),
  };
}

/** Split money by positive weights. Last non-zero share takes the rounding remainder. */
export function allocateIncomeMoney(money: IncomeMoney, weights: number[]): IncomeMoney[] {
  const clean = weights.map((w) => Math.max(0, Number(w) || 0));
  const sum = clean.reduce((s, w) => s + w, 0);
  if (clean.length === 0) return [];
  if (!(sum > 0)) {
    return clean.map((_, i) => (i === 0 ? { ...money } : { net: 0, sc: 0, gst: 0, total: 0 }));
  }
  const out: IncomeMoney[] = [];
  let usedNet = 0;
  let usedSc = 0;
  let usedGst = 0;
  let usedTotal = 0;
  let lastIdx = 0;
  for (let i = 0; i < clean.length; i++) if (clean[i]! > 0) lastIdx = i;
  for (let i = 0; i < clean.length; i++) {
    if (i === lastIdx) {
      out.push({
        net: roundNu(money.net - usedNet),
        sc: roundNu(money.sc - usedSc),
        gst: roundNu(money.gst - usedGst),
        total: roundNu(money.total - usedTotal),
      });
      continue;
    }
    const share = clean[i]! / sum;
    const part = {
      net: roundNu(money.net * share),
      sc: roundNu(money.sc * share),
      gst: roundNu(money.gst * share),
      total: roundNu(money.total * share),
    };
    usedNet = roundNu(usedNet + part.net);
    usedSc = roundNu(usedSc + part.sc);
    usedGst = roundNu(usedGst + part.gst);
    usedTotal = roundNu(usedTotal + part.total);
    out.push(part);
  }
  return out;
}

export type IncomeDeptSlice = {
  dept: IncomeDept;
  description: string;
  money: IncomeMoney;
};

/** Group POS items by department and split the parent bill by item net. */
export function splitIncomeByPosItems(money: IncomeMoney, items: PosIncomeItem[], fallbackDescription: string): IncomeDeptSlice[] {
  const live = items.filter((item) => !item.voided && (Number(item.lineNet) || 0) !== 0);
  if (live.length === 0) {
    return [
      {
        dept: classifyIncomeDept({ kind: "fb", description: fallbackDescription, name: fallbackDescription }),
        description: fallbackDescription,
        money,
      },
    ];
  }
  const groups = new Map<IncomeDept, { weight: number; names: string[] }>();
  for (const item of live) {
    const dept = classifyIncomeDept({
      kind: "fb",
      name: item.name,
      description: item.name,
      category: item.category,
      station: item.station,
      outletLabel: item.outletLabel,
    });
    const cur = groups.get(dept) ?? { weight: 0, names: [] };
    cur.weight = roundNu(cur.weight + (Number(item.lineNet) || 0));
    if (item.name.trim()) cur.names.push(item.name.trim());
    groups.set(dept, cur);
  }
  const depts = [...groups.keys()];
  const parts = allocateIncomeMoney(
    money,
    depts.map((d) => groups.get(d)!.weight),
  );
  return depts.map((dept, i) => ({
    dept,
    description: groups.get(dept)!.names.join(", ") || fallbackDescription,
    money: parts[i]!,
  }));
}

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
  posItems?: PosIncomeItem[] | null;
};

export type WalkInPosIncomeSource = {
  orderId: string;
  postedAt: string;
  invoiceNo: string | null;
  tableLabel: string | null;
  net: number;
  sc: number;
  gst: number;
  total: number;
  roomPaid: number;
  invoiced: boolean;
  items: PosIncomeItem[];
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
  posItems?: PosIncomeItem[] | null;
  folioLines?: FolioIncomeSource[] | null;
};

export type IncomeRow = {
  id: string;
  date: string;
  ref: string;
  head: IncomeHead;
  dept: IncomeDept;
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
  byDept: { dept: IncomeDept; label: string; total: number }[];
  byMonth: { ym: string; total: number }[];
};

function folioMoney(line: FolioIncomeSource): IncomeMoney {
  return { net: line.net, sc: line.sc, gst: line.gst, total: line.total };
}

function folioRowBase(line: FolioIncomeSource): Pick<IncomeRow, "date" | "ref" | "party" | "paid" | "open" | "status"> {
  return {
    date: line.postedAt.slice(0, 10),
    ref: line.confirmationNo ?? "",
    party: line.guestName ?? line.payer,
    paid: 0,
    open: 0,
    status: line.invoiced ? "posted" : "not_invoiced",
  };
}

function rowFromSlice(
  id: string,
  base: Pick<IncomeRow, "date" | "ref" | "party" | "paid" | "open" | "status">,
  slice: IncomeDeptSlice,
  paid = 0,
  open = 0,
): IncomeRow {
  return {
    id,
    ...base,
    head: incomeDeptHead(slice.dept),
    dept: slice.dept,
    description: slice.description,
    net: roundNu(slice.money.net),
    sc: roundNu(slice.money.sc),
    gst: roundNu(slice.money.gst),
    total: roundNu(slice.money.total),
    paid: roundNu(paid),
    open: roundNu(open),
  };
}

function classifyFolioLine(line: FolioIncomeSource): IncomeDept {
  const description = incomeClassifyDescription(line.kind, line.description);
  return classifyIncomeDept({
    kind: line.kind === "adjustment" ? undefined : line.kind,
    description,
    name: description,
  });
}

function folioSlices(line: FolioIncomeSource): IncomeDeptSlice[] {
  const money = folioMoney(line);
  const description = [line.roomNumber ? `Rm ${line.roomNumber}` : "", line.description].filter(Boolean).join(" · ");
  const items = line.posItems ?? [];
  if (items.length > 0 && (line.kind.trim().toLowerCase() === "fb" || line.kind.trim().toLowerCase() === "adjustment")) {
    return splitIncomeByPosItems(money, items, description);
  }
  return [{ dept: classifyFolioLine(line), description, money }];
}

/** Folio view: every revenue line posted in the period (reversals net out), invoiced or not. */
export function buildFolioIncomeRows(lines: FolioIncomeSource[]): IncomeRow[] {
  const rows: IncomeRow[] = [];
  for (const line of lines) {
    if (!folioKindIsRevenue(line.kind)) continue;
    const slices = folioSlices(line);
    const base = folioRowBase(line);
    for (const slice of slices) {
      const id = slices.length === 1 ? line.lineId : `${line.lineId}:${slice.dept}`;
      rows.push(rowFromSlice(id, base, slice));
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref) || a.id.localeCompare(b.id));
}

/** Walk-in POS settled outside a full room charge. Weight excludes the room-charged share. */
export function buildWalkInPosIncomeRows(orders: WalkInPosIncomeSource[]): IncomeRow[] {
  const rows: IncomeRow[] = [];
  for (const order of orders) {
    const weight = walkInPosWeight(order.total, order.roomPaid);
    if (!(weight > 0.0001)) continue;
    const money = scaleIncomeMoney(
      { net: order.net, sc: order.sc, gst: order.gst, total: order.total },
      weight,
    );
    if (!(Math.abs(money.total) > 0.004)) continue;
    const fallback = order.tableLabel ? `POS ${order.tableLabel}` : "POS";
    const slices = splitIncomeByPosItems(money, order.items, fallback);
    const base = {
      date: order.postedAt.slice(0, 10),
      ref: order.invoiceNo ?? order.orderId.slice(0, 8),
      party: fallback,
      paid: 0,
      open: 0,
      status: (order.invoiced ? "posted" : "not_invoiced") as IncomeRow["status"],
    };
    for (const slice of slices) {
      const id = slices.length === 1 ? `pos:${order.orderId}` : `pos:${order.orderId}:${slice.dept}`;
      rows.push(rowFromSlice(id, base, slice));
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref) || a.id.localeCompare(b.id));
}

function taxInvoicePaidOpen(doc: TaxInvoiceIncomeSource): { total: number; paid: number; open: number; gst: number; status: IncomeRow["status"] } {
  const total = roundNu(doc.amount);
  const settled = doc.settlementStatus === "paid" || doc.settlementStatus === "settled";
  const paid = roundNu(Math.min(total, settled ? total : Math.max(0, doc.paidAmount)));
  const open = roundNu(total - paid);
  const gst = roundNu(total - total / 1.05);
  return {
    total,
    paid,
    open,
    gst,
    status: open <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid",
  };
}

function folioDeptWeights(lines: FolioIncomeSource[]): { dept: IncomeDept; weight: number; description: string }[] {
  const groups = new Map<IncomeDept, { weight: number; names: string[] }>();
  for (const line of lines) {
    if (!folioKindIsRevenue(line.kind)) continue;
    for (const slice of folioSlices(line)) {
      const cur = groups.get(slice.dept) ?? { weight: 0, names: [] };
      cur.weight = roundNu(cur.weight + slice.money.total);
      if (slice.description.trim()) cur.names.push(slice.description.trim());
      groups.set(slice.dept, cur);
    }
  }
  return [...groups.entries()]
    .filter(([, g]) => Math.abs(g.weight) > 0.004)
    .map(([dept, g]) => ({ dept, weight: g.weight, description: g.names.slice(0, 4).join(", ") }));
}

/** Tax invoice view: issued INV/PSBN only; void and superseded documents are excluded. */
export function buildTaxInvoiceIncomeRows(docs: TaxInvoiceIncomeSource[]): IncomeRow[] {
  const rows: IncomeRow[] = [];
  for (const doc of docs) {
    if (!((doc.kind === "INV" || doc.kind === "PSBN") && doc.status === "issued" && !doc.supersededBy)) continue;
    const money = taxInvoicePaidOpen(doc);
    const base = {
      date: doc.issuedAt.slice(0, 10),
      ref: doc.docNo,
      party: doc.party ?? doc.guestName ?? "",
      paid: money.paid,
      open: money.open,
      status: money.status,
    };
    const billMoney: IncomeMoney = {
      net: roundNu(money.total - money.gst),
      sc: 0,
      gst: money.gst,
      total: money.total,
    };
    const fallback = [doc.kind, doc.stayRef].filter(Boolean).join(" · ");
    const posBill = doc.kind === "PSBN" || /^INV-POS-/i.test(doc.docNo);

    let slices: IncomeDeptSlice[] | null = null;
    if (posBill && (doc.posItems?.length ?? 0) > 0) {
      slices = splitIncomeByPosItems(billMoney, doc.posItems!, fallback);
    } else if (doc.kind === "INV" && (doc.folioLines?.length ?? 0) > 0) {
      const weights = folioDeptWeights(doc.folioLines!);
      if (weights.length > 0) {
        const parts = allocateIncomeMoney(
          billMoney,
          weights.map((w) => Math.abs(w.weight)),
        );
        const paidParts = allocateIncomeMoney(
          { net: money.paid, sc: 0, gst: 0, total: money.paid },
          weights.map((w) => Math.abs(w.weight)),
        );
        const openParts = allocateIncomeMoney(
          { net: money.open, sc: 0, gst: 0, total: money.open },
          weights.map((w) => Math.abs(w.weight)),
        );
        for (let i = 0; i < weights.length; i++) {
          const slice: IncomeDeptSlice = {
            dept: weights[i]!.dept,
            description: weights[i]!.description || fallback,
            money: parts[i]!,
          };
          const id = weights.length === 1 ? doc.docId : `${doc.docId}:${slice.dept}`;
          rows.push(rowFromSlice(id, base, slice, paidParts[i]!.total, openParts[i]!.total));
        }
        continue;
      }
    }

    if (!slices) {
      const dept: IncomeDept = posBill ? "food" : "rooms";
      slices = [{ dept, description: fallback, money: billMoney }];
    }

    const paidParts = allocateIncomeMoney(
      { net: money.paid, sc: 0, gst: 0, total: money.paid },
      slices.map((s) => Math.abs(s.money.total)),
    );
    const openParts = allocateIncomeMoney(
      { net: money.open, sc: 0, gst: 0, total: money.open },
      slices.map((s) => Math.abs(s.money.total)),
    );
    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i]!;
      const id = slices.length === 1 ? doc.docId : `${doc.docId}:${slice.dept}`;
      rows.push(rowFromSlice(id, base, slice, paidParts[i]?.total ?? 0, openParts[i]?.total ?? 0));
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref) || a.id.localeCompare(b.id));
}

export function summarizeIncome(mode: IncomeMode, rows: IncomeRow[]): IncomeSummary {
  const sum = (f: (r: IncomeRow) => number) => roundNu(rows.reduce((s, r) => s + f(r), 0));
  const heads = new Map<IncomeHead, number>();
  const depts = new Map<IncomeDept, number>();
  const months = new Map<string, number>();
  for (const r of rows) {
    heads.set(r.head, roundNu((heads.get(r.head) ?? 0) + r.total));
    depts.set(r.dept, roundNu((depts.get(r.dept) ?? 0) + r.total));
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
    byDept: [...depts.entries()]
      .map(([dept, total]) => ({ dept, label: INCOME_DEPT_LABEL[dept], total }))
      .sort((a, b) => b.total - a.total),
    byMonth: [...months.entries()].map(([ym, total]) => ({ ym, total })).sort((a, b) => a.ym.localeCompare(b.ym)),
  };
}

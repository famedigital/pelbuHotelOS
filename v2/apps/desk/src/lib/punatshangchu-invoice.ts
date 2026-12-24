/**
 * Punatshangchu Cottages tax-invoice stationery.
 * Layout and letterhead follow the hotel's paper TAX INVOICE.
 * Stamp, signature, and company seal images stay off the printed invoice.
 * Amounts always come from posted folio lines — never from the sample scan.
 */

import { displayHotelDocNo } from "./doc-numbers";

export const PUNATSHANGCHU_STATIONERY = {
  hotelName: "Punatshangchu Cottages",
  locality: "Wangdue:Bhutan",
  contact: "+975-17777688/77632266",
  tpn: "PAB01476",
  gstTpn: "P10156232-03",
  license: "1022083",
  bobAccount: "201537571",
  email: "cottagesreservations2025@gmail.com",
  logoSrc: "/brand/punatshangchu/logo.png?v=sonaxit",
  managerStampSrc: "/brand/punatshangchu/manager-stamp.png",
  preparedSignSrc: "/brand/punatshangchu/prepared-sign.png",
  companySealSrc: "/brand/punatshangchu/company-seal.png",
} as const;

const TAX_POLICY_PREFIX = "Tax policy";

export type PunatshangchuFolioLine = {
  id: string;
  kind: string;
  description: string;
  netAmount: number;
  scAmount: number;
  bstAmount: number;
  totalAmount: number;
  voided: boolean;
  stream: "master" | "personal";
};

export type PunatshangchuStaySlice = {
  confirmationNo: string;
  folioNo?: string | null;
  roomNumber?: string | null;
  roomsCount?: number;
  source: string;
  agencyName: string | null;
  typeName: string;
  nights: number;
  checkIn: string;
  checkOut: string;
  stream: "master" | "personal";
  balance: number;
  paid: number;
  lines: PunatshangchuFolioLine[];
};

export type PunatshangchuBillRow = {
  billType: string;
  billNo: string;
  items: string[];
  net: number;
  sc: number;
  gst: number;
  amount: number;
  status: string;
};

const BILL_TYPE_ORDER = [
  "Room",
  "Restaurant",
  "Laundry",
  "Minibar",
  "Transport",
  "Other",
] as const;

export function isPunatshangchuCottagesPaper(input: {
  slug?: string | null;
  name?: string | null;
}): boolean {
  const slug = (input.slug ?? "").trim().toLowerCase();
  const name = (input.name ?? "").trim().toLowerCase();
  if (
    slug === "punatshangchu-cottage" ||
    slug === "punatshangchu-cottages" ||
    slug === "punatsangchu-cottage" ||
    slug === "punatsangchu-cottages"
  ) {
    return true;
  }
  return (
    name.includes("punatshangchu cottage") ||
    name.includes("punatsangchu cottage")
  );
}

export function formatPunaInvoiceDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const day = String(d.getDate()).padStart(2, "0");
  const mon = d.toLocaleDateString("en-GB", { month: "short" });
  return `${day}-${mon}-${d.getFullYear()}`;
}

export function formatPunaSealDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${d.getFullYear()}`;
}

export function formatPunaMoney(n: number): string {
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function punaBillStatus(input: {
  balance: number;
  paid: number;
  agencyBill: boolean;
}): string {
  if (input.balance <= 0.009) return "Paid";
  if (input.paid > 0.009) return "Partial";
  if (input.agencyBill) return "Credit";
  return "Unpaid";
}

function billTypeForKind(kind: string): string {
  if (kind === "room") return "Room";
  if (kind === "fb") return "Restaurant";
  if (kind === "laundry") return "Laundry";
  if (kind === "minibar") return "Minibar";
  if (kind === "transport") return "Transport";
  return "Other";
}

function printableChargeLines(
  lines: PunatshangchuFolioLine[],
  stream: "master" | "personal",
): PunatshangchuFolioLine[] {
  return lines.filter(
    (line) =>
      !line.voided &&
      line.stream === stream &&
      line.kind !== "payment" &&
      !line.description.startsWith(TAX_POLICY_PREFIX),
  );
}

function roomItemLine(
  line: PunatshangchuFolioLine,
  slice: PunatshangchuStaySlice,
): string {
  const nights = Math.max(1, slice.nights || 1);
  const roomsCount = slice.roomsCount && slice.roomsCount > 0 ? slice.roomsCount : 1;
  const net = Math.round(line.netAmount);
  const rate = Math.round(line.netAmount / nights);
  const desc = line.description.trim();
  if (desc && /night/i.test(desc) && /\d/.test(desc)) {
    return desc.startsWith("-") ? desc : `-${desc}`;
  }
  return `-${slice.typeName}:${roomsCount} room(s)*${nights} night(s)*${rate}=${net}`;
}

function foodItemLine(line: PunatshangchuFolioLine): string {
  const desc = line.description.trim() || "F&B";
  return desc.startsWith("-") ? desc : `-${desc}`;
}

function billNoFor(slice: PunatshangchuStaySlice, billType: string): string {
  const folio = slice.folioNo?.trim()
    ? displayHotelDocNo(slice.folioNo)
    : slice.confirmationNo;
  if (billType === "Room") return `${folio} / Room`;
  if (billType === "Restaurant") return `${folio} / Food`;
  return `${folio} / ${billType}`;
}

export function buildPunatshangchuBillRows(
  slices: PunatshangchuStaySlice[],
): PunatshangchuBillRow[] {
  const rows: PunatshangchuBillRow[] = [];
  for (const slice of slices) {
    const charges = printableChargeLines(slice.lines, slice.stream);
    const status = punaBillStatus({
      balance: slice.balance,
      paid: slice.paid,
      agencyBill:
        slice.stream === "master" ||
        slice.source === "agent" ||
        Boolean(slice.agencyName?.trim()),
    });
    const grouped = new Map<string, PunatshangchuFolioLine[]>();
    for (const line of charges) {
      const type = billTypeForKind(line.kind);
      const bucket = grouped.get(type) ?? [];
      bucket.push(line);
      grouped.set(type, bucket);
    }
    const types = [
      ...BILL_TYPE_ORDER.filter((type) => grouped.has(type)),
      ...[...grouped.keys()].filter(
        (type) =>
          !BILL_TYPE_ORDER.includes(type as (typeof BILL_TYPE_ORDER)[number]),
      ),
    ];
    for (const billType of types) {
      const lines = grouped.get(billType) ?? [];
      if (lines.length === 0) continue;
      const items = lines.map((line) =>
        line.kind === "room" ? roomItemLine(line, slice) : foodItemLine(line),
      );
      rows.push({
        billType:
          slices.length > 1 && slice.roomNumber
            ? `${billType} · Rm ${slice.roomNumber}`
            : billType,
        billNo: billNoFor(slice, billType),
        items,
        net: lines.reduce((sum, line) => sum + line.netAmount, 0),
        sc: lines.reduce((sum, line) => sum + line.scAmount, 0),
        gst: lines.reduce((sum, line) => sum + line.bstAmount, 0),
        amount: lines.reduce((sum, line) => sum + line.totalAmount, 0),
        status,
      });
    }
  }
  return rows;
}

export function sumPunatshangchuBillRows(rows: PunatshangchuBillRow[]): {
  net: number;
  sc: number;
  gst: number;
  amount: number;
} {
  return {
    net: rows.reduce((sum, row) => sum + row.net, 0),
    sc: rows.reduce((sum, row) => sum + row.sc, 0),
    gst: rows.reduce((sum, row) => sum + row.gst, 0),
    amount: rows.reduce((sum, row) => sum + row.amount, 0),
  };
}

export function punatshangchuDocNo(input: {
  kind: "tax" | "proforma" | "folio";
  taxInvoiceNo?: string | null;
  folioNo?: string | null;
  fallback: string;
}): string {
  if (input.kind === "tax" && input.taxInvoiceNo?.trim()) {
    return displayHotelDocNo(input.taxInvoiceNo);
  }
  if (input.folioNo?.trim()) return displayHotelDocNo(input.folioNo);
  return input.fallback.replace(/\s·\s(draft|not issued)$/i, "").trim() || input.fallback;
}

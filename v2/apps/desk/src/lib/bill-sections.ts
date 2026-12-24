/**
 * Stay / department bill body. Empty Room / Food / Bar / Cafe / Conference
 * sections are omitted so a room-only stay never prints unused bars.
 */
import type { FolioLine } from "./front-office-store";
import type { StayFnbOrder } from "./stay-logistics-remote";
import type { PaperDept } from "./paper-numbers";

export type BillDeptId =
  | "room"
  | "food"
  | "bar"
  | "cafe"
  | "conference"
  | "laundry"
  | "minibar"
  | "transport"
  | "other";

export type RoomBillRow = {
  name: string;
  roomLabel: string;
  checkIn: string;
  checkOut: string;
  nationality: string;
  nights: number;
  rate: number;
  amount: number;
};

export function roomNoWithCategory(
  roomNumber?: string | null,
  category?: string | null,
): string {
  const no = (roomNumber ?? "").trim();
  const cat = (category ?? "").trim();
  if (no && cat) return `${no} · ${cat}`;
  return no || cat || "—";
}

export type ItemBillRow = {
  name: string;
  qty: number;
  rate: number;
  amount: number;
};

export type BillSection =
  | { id: "room"; title: "Room"; dept: "R"; roomRows: RoomBillRow[] }
  | { id: Exclude<BillDeptId, "room">; title: string; dept: PaperDept | null; items: ItemBillRow[] };

export type StayBillContext = {
  guestName: string;
  checkIn: string;
  checkOut: string;
  nationality: string;
  nights: number;
  roomNumber?: string | null;
  roomCategory?: string | null;
};

const SECTION_TITLE: Record<BillDeptId, string> = {
  room: "Room",
  food: "Food",
  bar: "Bar",
  cafe: "Cafe",
  conference: "Conference",
  laundry: "Laundry",
  minibar: "Minibar",
  transport: "Transport",
  other: "Other",
};

const SECTION_ORDER: BillDeptId[] = [
  "room",
  "food",
  "bar",
  "cafe",
  "conference",
  "laundry",
  "minibar",
  "transport",
  "other",
];

export function paperDeptForSection(id: BillDeptId): PaperDept | null {
  if (id === "room") return "R";
  if (id === "food") return "F";
  if (id === "bar") return "B";
  if (id === "cafe") return "CA";
  if (id === "conference") return "CF";
  return null;
}

export function classifyPosItem(input: {
  name?: string | null;
  station?: string | null;
  category?: string | null;
  outletLabel?: string | null;
}): Exclude<BillDeptId, "room"> {
  const blob = `${input.category ?? ""} ${input.station ?? ""} ${input.outletLabel ?? ""} ${input.name ?? ""}`.toLowerCase();
  if (/\b(banquet|conference|function|beo|hall)\b/.test(blob) || (input.category ?? "").toLowerCase() === "banquet") {
    return "conference";
  }
  if ((input.category ?? "").toLowerCase() === "cafe" || /\b(cafe|café|coffee)\b/.test(blob)) return "cafe";
  if ((input.station ?? "").toLowerCase() === "bar" || (input.category ?? "").toLowerCase() === "bar" || /\bbar\b/.test(blob)) {
    return "bar";
  }
  return "food";
}

export function classifyFolioCharge(line: Pick<FolioLine, "kind" | "description">): BillDeptId {
  if (line.kind === "room") return "room";
  if (line.kind === "laundry") return "laundry";
  if (line.kind === "minibar") return "minibar";
  if (line.kind === "transport") return "transport";
  if (line.kind === "fb") {
    return classifyPosItem({ name: line.description });
  }
  const desc = (line.description ?? "").toLowerCase();
  if (/\b(banquet|conference|function)\b/.test(desc)) return "conference";
  return "other";
}

function money2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function buildStayBillSections(input: {
  stay: StayBillContext;
  lines: FolioLine[];
  fnbOrders?: StayFnbOrder[] | null;
}): BillSection[] {
  const chargeLines = input.lines.filter((l) => !l.voided && l.kind !== "payment");
  const roomRows: RoomBillRow[] = [];
  const items = new Map<Exclude<BillDeptId, "room">, ItemBillRow[]>();

  const pushItem = (dept: Exclude<BillDeptId, "room">, row: ItemBillRow) => {
    const list = items.get(dept) ?? [];
    list.push(row);
    items.set(dept, list);
  };

  const usedFolioFb = new Set<string>();
  const fnb = input.fnbOrders ?? [];

  for (const order of fnb) {
    for (const item of order.items) {
      if (item.voided) continue;
      const dept = classifyPosItem({
        name: item.name,
        station: item.station,
        category: item.category,
        outletLabel: order.outletLabel,
      });
      pushItem(dept, {
        name: item.name,
        qty: item.qty,
        rate: money2(item.netUnit),
        amount: money2(item.lineNet),
      });
      if (order.folioLineId) usedFolioFb.add(order.folioLineId);
    }
  }

  for (const line of chargeLines) {
    const dept = classifyFolioCharge(line);
    if (dept === "room") {
      const nights = Math.max(1, input.stay.nights || 1);
      roomRows.push({
        name: input.stay.guestName,
        roomLabel: roomNoWithCategory(input.stay.roomNumber, input.stay.roomCategory),
        checkIn: input.stay.checkIn,
        checkOut: input.stay.checkOut,
        nationality: input.stay.nationality || "—",
        nights,
        rate: money2(line.netAmount / nights),
        amount: money2(line.totalAmount),
      });
      continue;
    }
    if (dept === "food" || dept === "bar" || dept === "cafe" || dept === "conference") {
      if (line.kind === "fb" && usedFolioFb.has(line.id)) continue;
      pushItem(dept, {
        name: line.description.trim() || SECTION_TITLE[dept],
        qty: 1,
        rate: money2(line.netAmount),
        amount: money2(line.totalAmount),
      });
      continue;
    }
    pushItem(dept, {
      name: line.description.trim() || SECTION_TITLE[dept],
      qty: 1,
      rate: money2(line.netAmount),
      amount: money2(line.totalAmount),
    });
  }

  const sections: BillSection[] = [];
  for (const id of SECTION_ORDER) {
    if (id === "room") {
      if (roomRows.length > 0) sections.push({ id: "room", title: "Room", dept: "R", roomRows });
      continue;
    }
    const rows = items.get(id) ?? [];
    if (rows.length === 0) continue;
    sections.push({
      id,
      title: SECTION_TITLE[id],
      dept: paperDeptForSection(id),
      items: rows,
    });
  }
  return sections;
}

export function inferPosPaperDept(
  lines: { name: string; station?: string | null; category?: string | null }[],
  tableLabel?: string | null,
): PaperDept {
  const counts: Record<"food" | "bar" | "cafe" | "conference", number> = {
    food: 0,
    bar: 0,
    cafe: 0,
    conference: 0,
  };
  for (const line of lines) {
    const dept = classifyPosItem({ ...line, outletLabel: tableLabel });
    if (dept === "bar" || dept === "cafe" || dept === "conference" || dept === "food") counts[dept] += 1;
  }
  const ranked = (Object.entries(counts) as [keyof typeof counts, number][]).sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  if (!top || top[1] === 0) return "F";
  return paperDeptForSection(top[0]) ?? "F";
}

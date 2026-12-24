/**
 * Sales register ↔ agent stays ↔ POS bills.
 * StayHub remains the stay editor; this only matches who owns which check.
 */
import { stayMatchesAgent } from "./intelligence/agent-intelligence";

export type SalesAgentRef = {
  id: string;
  name: string;
  code: string;
};

export type SalesStaySlice = {
  id: string;
  apiBookingId?: string;
  agentId?: string | null;
  agencyName?: string | null;
  guestName: string;
  confirmationNo: string;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  status: string;
};

export type SalesPosOrderSlice = {
  id: string;
  booking_id?: string | null;
  table_label?: string | null;
  sale_path?: string | null;
  business_date?: string | null;
  status: string;
  tenders?: string | null;
};

export function bookingIdOf(raw: unknown): string {
  return String(raw ?? "").trim();
}

export function stayOwnsBooking(stay: SalesStaySlice, bookingId: string): boolean {
  if (!bookingId) return false;
  return stay.apiBookingId === bookingId || stay.id === bookingId;
}

export function salesStayMatchesAgent(stay: SalesStaySlice, agent: SalesAgentRef): boolean {
  if (stay.agentId && stay.agentId === agent.id) return true;
  return stayMatchesAgent({ agencyName: stay.agencyName ?? null }, agent);
}

export function stayOverlapsRange(
  stay: Pick<SalesStaySlice, "checkIn" | "checkOut">,
  from: string,
  to: string,
): boolean {
  const start = from || "0000-01-01";
  const end = to || "9999-12-31";
  return stay.checkIn <= end && stay.checkOut >= start;
}

export function staysForSalesAgent(
  stays: readonly SalesStaySlice[],
  agent: SalesAgentRef,
  from: string,
  to: string,
): SalesStaySlice[] {
  return stays
    .filter((s) => s.status !== "cancelled" && s.status !== "no_show")
    .filter((s) => salesStayMatchesAgent(s, agent))
    .filter((s) => stayOverlapsRange(s, from, to))
    .sort((a, b) => {
      const rank = (s: SalesStaySlice) =>
        s.status === "checked_in" ? 0 : s.status === "confirmed" || s.status === "held" ? 1 : 2;
      return rank(a) - rank(b) || b.checkIn.localeCompare(a.checkIn);
    });
}

export function preferredStayForHub(stays: readonly SalesStaySlice[]): SalesStaySlice | null {
  return stays[0] ?? null;
}

function roomKey(label: string | null | undefined): string {
  return String(label ?? "")
    .replace(/^rm\.?\s*/i, "")
    .replace(/^room\s*/i, "")
    .trim()
    .toLowerCase();
}

function isRoomCharge(order: SalesPosOrderSlice): boolean {
  const tenders = String(order.tenders ?? "").toLowerCase();
  const path = String(order.sale_path ?? "").toLowerCase();
  return tenders.includes("room_charge") || path === "room" || path === "room_service";
}

export function posOrderMatchesStay(order: SalesPosOrderSlice, stay: SalesStaySlice): boolean {
  const bookingId = bookingIdOf(order.booking_id);
  if (bookingId) return stayOwnsBooking(stay, bookingId);
  if (!isRoomCharge(order)) return false;
  const table = roomKey(order.table_label);
  const room = roomKey(stay.roomNumber);
  if (!table || !room || table !== room) return false;
  const day = String(order.business_date ?? "").slice(0, 10);
  if (!day) return false;
  return stay.checkIn <= day && day <= stay.checkOut;
}

export function posOrdersForStays(
  orders: readonly SalesPosOrderSlice[],
  stays: readonly SalesStaySlice[],
): SalesPosOrderSlice[] {
  return orders.filter(
    (o) =>
      (o.status === "settled" || o.status === "void") &&
      stays.some((s) => posOrderMatchesStay(o, s)),
  );
}

export function stayForPosOrder(
  order: SalesPosOrderSlice,
  stays: readonly SalesStaySlice[],
): SalesStaySlice | null {
  return stays.find((s) => posOrderMatchesStay(order, s)) ?? null;
}

export type SalesBillStayMeta = {
  stayId: string | null;
  roomNumber: string | null;
  agentName: string | null;
  guestName: string | null;
};

/** Room + agent for a POS check. Table label fills room when the stay join is missing. */
export function salesBillStayMeta(
  order: SalesPosOrderSlice,
  stays: readonly SalesStaySlice[],
): SalesBillStayMeta {
  const stay = stayForPosOrder(order, stays);
  const tableRoom = roomKey(order.table_label);
  const roomFromTable =
    tableRoom && /^[a-z0-9][a-z0-9-]*$/i.test(tableRoom) && tableRoom !== "counter"
      ? String(order.table_label ?? "")
          .replace(/^rm\.?\s*/i, "")
          .replace(/^room\s*/i, "")
          .trim()
      : "";
  return {
    stayId: stay?.id ?? null,
    roomNumber: stay?.roomNumber?.trim() || roomFromTable || null,
    agentName: stay?.agencyName?.trim() || null,
    guestName: stay?.guestName ?? null,
  };
}

export type SalesAgentRow = SalesAgentRef & {
  stays: number;
  inHouse: number;
  posBills: number;
};

export function buildSalesAgentRows(input: {
  agents: readonly SalesAgentRef[];
  stays: readonly SalesStaySlice[];
  orders: readonly SalesPosOrderSlice[];
  from: string;
  to: string;
  query: string;
}): SalesAgentRow[] {
  const q = input.query.trim().toLowerCase();
  const rows: SalesAgentRow[] = [];
  for (const agent of input.agents) {
    if (q && !agent.name.toLowerCase().includes(q) && !agent.code.toLowerCase().includes(q)) {
      continue;
    }
    const mine = staysForSalesAgent(input.stays, agent, input.from, input.to);
    rows.push({
      ...agent,
      stays: mine.length,
      inHouse: mine.filter((s) => s.status === "checked_in").length,
      posBills: posOrdersForStays(input.orders, mine).length,
    });
  }
  return rows.sort((a, b) => {
    if (b.inHouse !== a.inHouse) return b.inHouse - a.inHouse;
    if (b.posBills !== a.posBills) return b.posBills - a.posBills;
    if (b.stays !== a.stays) return b.stays - a.stays;
    return a.name.localeCompare(b.name);
  });
}

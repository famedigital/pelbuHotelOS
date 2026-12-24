/**
 * Pure helpers for Reservations workbench — filter / sort / money / export.
 */
import { occupancyCodeFromAdults } from "./stay-occupancy";
export type ResStayLike = {
  id: string;
  guestName: string;
  confirmationNo: string;
  roomNumber: string | null;
  roomId: string | null;
  groupName: string | null;
  groupId?: string | null;
  guestPhone: string;
  agencyName: string | null;
  source: string;
  status: string;
  checkIn: string;
  checkOut: string;
  createdAt?: string | null;
  nationality?: string;
  mealPlan?: string;
  typeCode?: string;
  adults?: number;
};

export type ResStatusTab =
  | "all"
  | "confirmed"
  | "held"
  | "checked_in"
  | "checked_out"
  | "cancelled";

export type ResSortKey =
  | "created"
  | "arrival"
  | "departure"
  | "guest"
  | "amount"
  | "balance"
  | "conf";

export type ResMoneyChip =
  | "none"
  | "balance_due"
  | "follow_up"
  | "agent_only"
  | "unassigned";

export function stayOverlapsResRange(
  stay: Pick<ResStayLike, "checkIn" | "checkOut">,
  fromDate: string,
  toDate: string,
): boolean {
  if (!fromDate && !toDate) return true;
  const from = fromDate || "0000-01-01";
  const to = toDate || "9999-12-31";
  return stay.checkIn <= to && stay.checkOut >= from;
}

export function matchesResStatus(stay: ResStayLike, tab: ResStatusTab): boolean {
  if (tab === "all") return true;
  if (tab === "held") return stay.status === "held";
  return stay.status === tab;
}

export function matchesResSearch(stay: ResStayLike, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    stay.guestName.toLowerCase().includes(q) ||
    stay.confirmationNo.toLowerCase().includes(q) ||
    (stay.roomNumber ?? "").toLowerCase().includes(q) ||
    (stay.groupName ?? "").toLowerCase().includes(q) ||
    stay.guestPhone.toLowerCase().includes(q) ||
    (stay.agencyName ?? "").toLowerCase().includes(q)
  );
}

export function isCheckoutUnpaid(stay: ResStayLike, balance: number): boolean {
  return stay.status === "checked_out" && balance > 0.5;
}

export function isUnassignedLive(stay: ResStayLike): boolean {
  if (stay.roomId || stay.roomNumber) return false;
  return stay.status === "confirmed" || stay.status === "held";
}

function createdStamp(stay: ResStayLike): string {
  return stay.createdAt?.trim() || stay.confirmationNo;
}

export function filterReservations(input: {
  stays: ResStayLike[];
  balances: Record<string, number>;
  amounts?: Record<string, number>;
  status: ResStatusTab;
  source: string;
  agent: string;
  query: string;
  fromDate: string;
  toDate: string;
  moneyChip: ResMoneyChip;
  sort: ResSortKey;
}): ResStayLike[] {
  const agentQ = input.agent.trim().toLowerCase();
  let list = input.stays.filter((s) => {
    if (!matchesResStatus(s, input.status)) return false;
    if (input.source !== "all" && s.source !== input.source) return false;
    if (agentQ && agentQ !== "all") {
      const agency = (s.agencyName ?? "").toLowerCase();
      if (!agency.includes(agentQ)) return false;
    }
    if (!matchesResSearch(s, input.query)) return false;
    if (!stayOverlapsResRange(s, input.fromDate, input.toDate)) return false;
    const bal = input.balances[s.id] ?? 0;
    if (input.moneyChip === "balance_due" && bal <= 0.5) return false;
    if (input.moneyChip === "follow_up" && !isCheckoutUnpaid(s, bal)) return false;
    if (input.moneyChip === "agent_only" && s.source !== "agent" && !s.agencyName)
      return false;
    if (input.moneyChip === "unassigned" && !isUnassignedLive(s)) return false;
    return true;
  });

  const amounts = input.amounts ?? input.balances;
  list = [...list].sort((a, b) => {
    const balA = input.balances[a.id] ?? 0;
    const balB = input.balances[b.id] ?? 0;
    if (input.sort === "created") {
      return createdStamp(b).localeCompare(createdStamp(a)) || a.guestName.localeCompare(b.guestName);
    }
    if (input.sort === "departure") return a.checkOut.localeCompare(b.checkOut);
    if (input.sort === "guest") return a.guestName.localeCompare(b.guestName);
    if (input.sort === "amount") {
      return (amounts[b.id] ?? 0) - (amounts[a.id] ?? 0) || a.guestName.localeCompare(b.guestName);
    }
    if (input.sort === "balance") return balB - balA;
    if (input.sort === "conf") return a.confirmationNo.localeCompare(b.confirmationNo);
    return (
      a.checkIn.localeCompare(b.checkIn) || a.guestName.localeCompare(b.guestName)
    );
  });
  return list;
}

export type ResListEntry<T extends ResStayLike> =
  | { kind: "stay"; stay: T }
  | {
      kind: "group";
      groupId: string;
      name: string;
      agencyName: string | null;
      members: T[];
      checkIn: string;
      checkOut: string;
      statusCounts: Record<string, number>;
      roomsAssigned: number;
    };

/** Human label for a group — never the raw id. */
export function groupDisplayName(
  members: Pick<ResStayLike, "groupName" | "agencyName">[],
  groupId: string,
): string {
  const named = members.find((m) => m.groupName?.trim())?.groupName?.trim();
  if (named) return named;
  const agency = members.find((m) => m.agencyName?.trim())?.agencyName?.trim();
  if (agency) return agency;
  return `GRP-${groupId.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase()}`;
}

/**
 * Collapse rooms of the same group into one entry at the position of its first
 * member in the (already filtered + sorted) list. A group with a single visible
 * room stays a plain row.
 */
export function groupReservationEntries<T extends ResStayLike>(list: T[]): ResListEntry<T>[] {
  const byGroup = new Map<string, T[]>();
  for (const s of list) {
    if (!s.groupId) continue;
    const arr = byGroup.get(s.groupId) ?? [];
    arr.push(s);
    byGroup.set(s.groupId, arr);
  }
  const out: ResListEntry<T>[] = [];
  const emitted = new Set<string>();
  for (const s of list) {
    const members = s.groupId ? byGroup.get(s.groupId) : undefined;
    if (!s.groupId || !members || members.length < 2) {
      out.push({ kind: "stay", stay: s });
      continue;
    }
    if (emitted.has(s.groupId)) continue;
    emitted.add(s.groupId);
    const statusCounts: Record<string, number> = {};
    for (const m of members) statusCounts[m.status] = (statusCounts[m.status] ?? 0) + 1;
    out.push({
      kind: "group",
      groupId: s.groupId,
      name: groupDisplayName(members, s.groupId),
      agencyName: members.find((m) => m.agencyName?.trim())?.agencyName?.trim() ?? null,
      members,
      checkIn: members.reduce((min, m) => (m.checkIn < min ? m.checkIn : min), members[0]!.checkIn),
      checkOut: members.reduce(
        (max, m) => (m.checkOut > max ? m.checkOut : max),
        members[0]!.checkOut,
      ),
      statusCounts,
      roomsAssigned: members.filter((m) => Boolean(m.roomId || m.roomNumber)).length,
    });
  }
  return out;
}

export function sumUnpaidNow(
  stays: ResStayLike[],
  balances: Record<string, number>,
): number {
  return stays
    .filter((s) => s.status === "checked_in" || s.status === "confirmed")
    .reduce((n, s) => n + Math.max(0, balances[s.id] ?? 0), 0);
}

export function countFollowUp(
  stays: ResStayLike[],
  balances: Record<string, number>,
): number {
  return stays.filter((s) => isCheckoutUnpaid(s, balances[s.id] ?? 0)).length;
}

export function agencyOptions(stays: ResStayLike[]): string[] {
  const set = new Set<string>();
  for (const s of stays) {
    const name = s.agencyName?.trim();
    if (name) set.add(name);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function reservationsToCsv(
  stays: ResStayLike[],
  balances: Record<string, number>,
  paidById: Record<string, number>,
): string {
  const header =
    "Conf,Guest,Status,CheckIn,CheckOut,Room,Occ,Source,Agent,Paid,Balance";
  const rows = stays.map((s) => {
    const bal = Math.max(0, balances[s.id] ?? 0);
    const paid = Math.max(0, paidById[s.id] ?? 0);
    const cells = [
      s.confirmationNo,
      s.guestName,
      s.status,
      s.checkIn,
      s.checkOut,
      s.roomNumber ?? "",
      occupancyCodeFromAdults(s.adults) ?? "",
      s.source,
      s.agencyName ?? "",
      paid.toFixed(2),
      bal.toFixed(2),
    ];
    return cells.map(csvEscape).join(",");
  });
  return [header, ...rows].join("\n");
}

function csvEscape(v: string): string {
  if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

/**
 * Housekeeping print board — one category per room, in run order, so the paper reads
 * as a to-do list (what to clean first) instead of a floor dump.
 */
export type HkBoardCategory = "departure" | "arrival" | "dirty" | "stayover" | "ready" | "ooo";

export const HK_BOARD_ORDER: HkBoardCategory[] = [
  "departure",
  "arrival",
  "dirty",
  "stayover",
  "ready",
  "ooo",
];

export const HK_BOARD_META: Record<HkBoardCategory, { title: string; task: string }> = {
  departure: { title: "Check-out today", task: "Full clean after guest leaves" },
  arrival: { title: "Arriving today", task: "Prepare & inspect before arrival" },
  dirty: { title: "Vacant dirty", task: "Full clean" },
  stayover: { title: "Stayover", task: "Service room · towels · amenities" },
  ready: { title: "Vacant ready", task: "No work · quick look only" },
  ooo: { title: "Out of order", task: "Do not sell · maintenance" },
};

export type HkBoardStay = {
  status: string;
  checkIn: string;
  checkOut: string;
};

export function hkBoardCategory(
  roomHk: string,
  stay: HkBoardStay | undefined,
  businessDate: string,
): HkBoardCategory {
  if (roomHk === "ooo") return "ooo";
  if (stay?.status === "checked_in") {
    return stay.checkOut <= businessDate ? "departure" : "stayover";
  }
  if (stay && stay.checkIn === businessDate) return "arrival";
  if (roomHk === "dirty") return "dirty";
  return "ready";
}

export type HkBoardRoom = { id: string; number: string; hkStatus: string };

export type HkBoardGroup<R extends HkBoardRoom> = {
  category: HkBoardCategory;
  rooms: R[];
};

export function buildHkBoard<R extends HkBoardRoom>(
  rooms: R[],
  stayForRoom: (roomId: string) => HkBoardStay | undefined,
  businessDate: string,
): { groups: HkBoardGroup<R>[]; counts: Record<HkBoardCategory, number> } {
  const buckets = new Map<HkBoardCategory, R[]>(HK_BOARD_ORDER.map((c) => [c, []]));
  for (const r of rooms) {
    buckets.get(hkBoardCategory(r.hkStatus, stayForRoom(r.id), businessDate))!.push(r);
  }
  const counts = {} as Record<HkBoardCategory, number>;
  const groups: HkBoardGroup<R>[] = [];
  for (const c of HK_BOARD_ORDER) {
    const list = buckets
      .get(c)!
      .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
    counts[c] = list.length;
    if (list.length > 0) groups.push({ category: c, rooms: list });
  }
  return { groups, counts };
}

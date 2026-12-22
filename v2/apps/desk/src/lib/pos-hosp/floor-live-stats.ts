import type { TableStage } from "./table-stage";

export type FloorLiveTable = {
  stage?: TableStage | null;
  covers?: number | null;
  checkId?: string | null;
  totalNu?: number | null;
  dishCount?: number | null;
};

export type FloorLiveStats = {
  /** Open tickets (any channel with a check) */
  orders: number;
  /** Tables with live activity on the board */
  tables: number;
  /** Free / seatable tables */
  freeTables: number;
  /** Sum of covers on live tables */
  people: number;
  ordered: number;
  cooking: number;
  eating: number;
  qr: number;
  bill: number;
  /** Open checks still owing Nu */
  unpaid: number;
  unpaidNu: number;
  /** Settled today (Thimphu day) — from floor payload */
  paid: number;
  /** Sum of dish lines on live tickets */
  dishes: number;
};

export function summarizeFloorLive(input: {
  liveTables: FloorLiveTable[];
  freeTableCount?: number;
  paidToday?: number;
}): FloorLiveStats {
  const live = input.liveTables || [];
  let people = 0;
  let ordered = 0;
  let cooking = 0;
  let eating = 0;
  let qr = 0;
  let bill = 0;
  let unpaid = 0;
  let unpaidNu = 0;
  let dishes = 0;
  const checkIds = new Set<string>();

  for (const t of live) {
    const stage = t.stage || "free";
    if (stage === "ordered") ordered += 1;
    else if (stage === "cooking") cooking += 1;
    else if (stage === "eating") eating += 1;
    else if (stage === "qr") qr += 1;
    else if (stage === "bill") bill += 1;

    people += Math.max(0, Number(t.covers) || 0);
    dishes += Math.max(0, Number(t.dishCount) || 0);
    if (t.checkId) checkIds.add(t.checkId);
    const due = Number(t.totalNu) || 0;
    if (t.checkId && due > 0) {
      unpaid += 1;
      unpaidNu += due;
    }
  }

  return {
    orders: checkIds.size || live.filter((t) => t.checkId).length,
    tables: live.length,
    freeTables: Math.max(0, Number(input.freeTableCount) || 0),
    people,
    ordered,
    cooking,
    eating,
    qr,
    bill,
    unpaid,
    unpaidNu: Math.round(unpaidNu * 100) / 100,
    paid: Math.max(0, Number(input.paidToday) || 0),
    dishes,
  };
}

/**
 * Restaurant Counter (GoKora HospitalityTouchTill parity) — pure check math.
 * Server is the only source of line price; these helpers never accept client prices.
 */
import { posCheckTotalFromNet, type PosTenderKind } from "./index.js";

export type HospLineStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "cancelled"
  | "voided"
  | "changed";

export type HospLineMath = {
  qty: number;
  netUnit: number;
  firedQty: number;
  lineStatus: HospLineStatus;
};

/** Only approved lines are billable (pending QR lines await staff approval). */
export function hospBillableNet(lines: ReadonlyArray<HospLineMath>): number {
  const net = lines
    .filter((l) => l.lineStatus === "approved")
    .reduce((s, l) => s + l.netUnit * l.qty, 0);
  return Math.round(net * 100) / 100;
}

export function hospCheckTotals(lines: ReadonlyArray<HospLineMath>) {
  return posCheckTotalFromNet(hospBillableNet(lines));
}

/** Qty still to send to kitchen/bar for one line. */
export function hospFireableQty(line: HospLineMath): number {
  if (line.lineStatus !== "approved") return 0;
  return Math.max(0, line.qty - line.firedQty);
}

/** Cancel (no PIN) is only allowed before any qty reached the kitchen. */
export function hospCanCancelLine(line: HospLineMath): boolean {
  return (
    (line.lineStatus === "approved" || line.lineStatus === "pending") && line.firedQty === 0
  );
}

/** Void (owner PIN) is for lines already fired to kitchen/bar. */
export function hospCanVoidLine(line: HospLineMath): boolean {
  return line.lineStatus === "approved" && line.firedQty > 0;
}

/** Clear whole check only when nothing has been fired. */
export function hospCanClearCheck(lines: ReadonlyArray<HospLineMath>): boolean {
  return lines.every((l) => l.firedQty === 0 || l.lineStatus !== "approved");
}

export type HospPayMop = "cash" | "qr" | "card" | "credit" | "room" | "split";
export type HospPayLegMop = "cash" | "qr" | "card" | "credit";

export type HospTenderLeg = {
  tender: PosTenderKind;
  amount: number;
  cashGiven: number | null;
  externalRef: string | null;
};

const LEG_TENDER: Record<HospPayLegMop, PosTenderKind> = {
  cash: "cash",
  qr: "rma_qr",
  card: "card",
  credit: "city_ledger",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Normalize a Counter tender into ledger legs. Split legs must sum exactly to the
 * server total; room charge is always the full amount on one folio line.
 */
export function resolveHospTender(args: {
  totalBtn: number;
  mop: HospPayMop;
  cashGivenBtn?: number | null;
  journal?: string | null;
  splits?: ReadonlyArray<{ mop: HospPayLegMop; amountNu: number; journal?: string | null }>;
}): { ok: true; legs: HospTenderLeg[]; changeBtn: number } | { ok: false; error: string } {
  const total = round2(args.totalBtn);
  if (!(total > 0)) return { ok: false, error: "Nothing to settle" };
  const journal = args.journal?.trim() || null;

  if (args.mop === "room") {
    return {
      ok: true,
      legs: [{ tender: "room_charge", amount: total, cashGiven: null, externalRef: null }],
      changeBtn: 0,
    };
  }

  if (args.mop === "split") {
    const splits = args.splits ?? [];
    if (splits.length < 2) return { ok: false, error: "Split needs at least 2 payers" };
    if (splits.length > 8) return { ok: false, error: "Split supports up to 8 payers" };
    const legs: HospTenderLeg[] = [];
    for (const s of splits) {
      const amount = round2(Number(s.amountNu));
      if (!(amount > 0)) return { ok: false, error: "Each payer amount must be above 0" };
      const ref = s.journal?.trim() || null;
      if (s.mop === "qr" && !ref) {
        return { ok: false, error: "mBoB / QR payer needs a journal number" };
      }
      legs.push({
        tender: LEG_TENDER[s.mop],
        amount,
        cashGiven: s.mop === "cash" ? amount : null,
        externalRef: ref,
      });
    }
    const sum = round2(legs.reduce((n, l) => n + l.amount, 0));
    if (Math.abs(sum - total) > 0.005) {
      return { ok: false, error: `Split total Nu ${sum} must equal bill Nu ${total}` };
    }
    return { ok: true, legs, changeBtn: 0 };
  }

  if (args.mop === "cash") {
    const given = args.cashGivenBtn == null ? total : round2(Number(args.cashGivenBtn));
    if (given + 1e-9 < total) {
      return { ok: false, error: `Cash short — need ${total}, got ${given}` };
    }
    return {
      ok: true,
      legs: [{ tender: "cash", amount: total, cashGiven: given, externalRef: null }],
      changeBtn: round2(given - total),
    };
  }

  if (args.mop === "qr" && !journal) {
    return { ok: false, error: "Enter the mBoB / QR journal number" };
  }

  return {
    ok: true,
    legs: [{ tender: LEG_TENDER[args.mop], amount: total, cashGiven: null, externalRef: journal }],
    changeBtn: 0,
  };
}

/** Walk-in GST invoice only when no leg is deferred AR or folio. */
export function hospTenderIssuesInvoice(legs: ReadonlyArray<HospTenderLeg>): boolean {
  return legs.every(
    (l) => l.tender === "cash" || l.tender === "card" || l.tender === "rma_qr",
  );
}

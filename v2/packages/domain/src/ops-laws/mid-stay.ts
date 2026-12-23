/** Mid-stay date laws: early departure and room move from a night. Dates are YYYY-MM-DD stay nights. */

import { thimphuDateOffset } from "../dates/index.js";

/** Nights of a stay: every date in [checkIn, checkOut). */
export function stayNights(checkIn: string, checkOut: string): string[] {
  const out: string[] = [];
  for (let d = checkIn; d < checkOut; d = thimphuDateOffset(d, 1)) out.push(d);
  return out;
}

export type EarlyDeparturePlan =
  | { ok: true; checkOut: string; keptNights: string[]; unusedNights: string[] }
  | { ok: false; error: string };

/**
 * Guest leaves on `businessDate` before the booked check-out. Arrival-day departure still bills
 * the first night (check-out = check-in + 1).
 */
export function earlyDeparturePlan(
  checkIn: string,
  checkOut: string,
  businessDate: string,
): EarlyDeparturePlan {
  const newCheckOut = businessDate > checkIn ? businessDate : thimphuDateOffset(checkIn, 1);
  if (newCheckOut >= checkOut) {
    return { ok: false, error: "The stay already ends today — use normal check-out" };
  }
  return {
    ok: true,
    checkOut: newCheckOut,
    keptNights: stayNights(checkIn, newCheckOut),
    unusedNights: stayNights(newCheckOut, checkOut),
  };
}

export type MoveFromDatePlan =
  | { ok: true; fromDate: string; keptNights: string[]; movedNights: string[] }
  | { ok: false; error: string };

/**
 * Split a stay for a room move from `fromDate`. In-house guests cannot move nights already slept
 * (before `businessDate`); an in-house move without a date starts tonight.
 */
export function moveFromDatePlan(input: {
  checkIn: string;
  checkOut: string;
  businessDate: string;
  inHouse: boolean;
  fromDate?: string;
}): MoveFromDatePlan {
  const { checkIn, checkOut, businessDate, inHouse } = input;
  const midStay = inHouse && businessDate > checkIn && businessDate < checkOut;
  const from = input.fromDate ?? (midStay ? businessDate : checkIn);
  if (from < checkIn || from >= checkOut) {
    return { ok: false, error: "Move date must be a night of the stay" };
  }
  if (inHouse && from < businessDate) {
    return { ok: false, error: "Cannot move a night that is already over" };
  }
  return {
    ok: true,
    fromDate: from,
    keptNights: stayNights(checkIn, from),
    movedNights: stayNights(from, checkOut),
  };
}

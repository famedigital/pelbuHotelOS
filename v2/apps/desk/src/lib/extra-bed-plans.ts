import type { DailyStayPlan, MealPlan } from "./front-office-store";

/** Extra beds for a party: never more than one per room, never negative. */
export function clampExtraBeds(beds: number, rooms: number): number {
  if (!Number.isFinite(beds) || !Number.isFinite(rooms)) return 0;
  return Math.max(0, Math.min(Math.floor(beds), Math.floor(rooms)));
}

/** Room index i (0-based) of an N-room party gets an extra bed when i < beds. */
export function roomGetsExtraBed(index: number, beds: number, rooms: number): boolean {
  return index < clampExtraBeds(beds, rooms);
}

/** One plan per night with the extra bed on; null when the room has no bed (keep default schedule). */
export function initialExtraBedPlans(
  dates: readonly string[],
  nightlyNet: number,
  mealPlan: MealPlan,
  hasBed: boolean,
): DailyStayPlan[] | undefined {
  if (!hasBed || dates.length === 0) return undefined;
  return dates.map((date) => ({ date, nightlyNet, mealPlan, extraBed: true }));
}

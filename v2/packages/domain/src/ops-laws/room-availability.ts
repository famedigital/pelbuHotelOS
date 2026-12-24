/**
 * A room number is available only when every night of the stay is free right now:
 * not out of order, not blocked, not assigned, and not held by another desk session.
 */

export type RoomNightHold = {
  roomId: string;
  stayDate: string;
  staffId: string;
  holdToken: string;
  expiresAt: string;
  releasedAt?: string | null;
};

export type RoomNightBlock = {
  roomId: string;
  fromDate: string;
  toDate: string;
  releasedAt?: string | null;
};

export type RoomNightAssignment = {
  roomId: string;
  stayDate: string;
  active: boolean;
  bookingLineId?: string;
};

export function holdIsLive(hold: RoomNightHold, nowMs: number): boolean {
  if (hold.releasedAt) return false;
  const exp = Date.parse(hold.expiresAt);
  return Number.isFinite(exp) && exp > nowMs;
}

export function roomHeldByOther(input: {
  roomId: string;
  nights: readonly string[];
  holds: readonly RoomNightHold[];
  holderHoldTokens: readonly string[];
  nowMs: number;
}): boolean {
  const nights = new Set(input.nights);
  const mine = new Set(input.holderHoldTokens);
  return input.holds.some(
    (h) =>
      h.roomId === input.roomId &&
      nights.has(h.stayDate) &&
      holdIsLive(h, input.nowMs) &&
      !mine.has(h.holdToken),
  );
}

export function roomBlockedOnNights(
  roomId: string,
  nights: readonly string[],
  blocks: readonly RoomNightBlock[],
): boolean {
  return blocks.some(
    (b) =>
      b.roomId === roomId &&
      !b.releasedAt &&
      nights.some((d) => b.fromDate <= d && d < b.toDate),
  );
}

export function roomAssignedOnNights(input: {
  roomId: string;
  nights: readonly string[];
  assignments: readonly RoomNightAssignment[];
  excludeBookingLineId?: string | null;
}): boolean {
  const nights = new Set(input.nights);
  return input.assignments.some(
    (a) =>
      a.active &&
      a.roomId === input.roomId &&
      nights.has(a.stayDate) &&
      a.bookingLineId !== input.excludeBookingLineId,
  );
}

/** True when this room number can be offered for these nights. */
export function roomAvailableForNights(input: {
  roomId: string;
  ooo: boolean;
  nights: readonly string[];
  blocks: readonly RoomNightBlock[];
  assignments: readonly RoomNightAssignment[];
  holds: readonly RoomNightHold[];
  holderHoldTokens: readonly string[];
  excludeBookingLineId?: string | null;
  nowMs: number;
}): boolean {
  if (input.ooo) return false;
  if (input.nights.length === 0) return false;
  if (roomBlockedOnNights(input.roomId, input.nights, input.blocks)) return false;
  if (
    roomAssignedOnNights({
      roomId: input.roomId,
      nights: input.nights,
      assignments: input.assignments,
      excludeBookingLineId: input.excludeBookingLineId,
    })
  ) {
    return false;
  }
  if (
    roomHeldByOther({
      roomId: input.roomId,
      nights: input.nights,
      holds: input.holds,
      holderHoldTokens: input.holderHoldTokens,
      nowMs: input.nowMs,
    })
  ) {
    return false;
  }
  return true;
}

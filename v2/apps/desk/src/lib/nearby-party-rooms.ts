/**
 * Fast Book party suggestions: keep a multi-room booking on nearby rooms.
 * Ranking is a hint only — the desk still holds and assigns on tap.
 */

export type NearbyRoomRef = {
  id: string;
  number: string;
  floor: number;
  hkStatus: string;
};

export type NearbySuggestion = {
  room: NearbyRoomRef;
  score: number;
  reason: string;
};

function roomNumberValue(number: string): number | null {
  const value = Number(number);
  return Number.isFinite(value) ? value : null;
}

function hkBonus(status: string): number {
  if (status === "inspected" || status === "clean") return 40;
  if (status === "dirty") return -20;
  return 0;
}

function distanceTo(room: NearbyRoomRef, anchor: NearbyRoomRef): number {
  const floorGap = Math.abs(room.floor - anchor.floor);
  const a = roomNumberValue(room.number);
  const b = roomNumberValue(anchor.number);
  const numberGap = a != null && b != null ? Math.abs(a - b) : 40;
  return floorGap * 100 + numberGap;
}

export function nearbyReason(room: NearbyRoomRef, anchors: readonly NearbyRoomRef[]): string {
  if (anchors.length === 0) return `Floor ${room.floor}`;
  let nearest = anchors[0]!;
  let best = distanceTo(room, nearest);
  for (const anchor of anchors.slice(1)) {
    const dist = distanceTo(room, anchor);
    if (dist < best) {
      best = dist;
      nearest = anchor;
    }
  }
  if (room.floor === nearest.floor) {
    const a = roomNumberValue(room.number);
    const b = roomNumberValue(nearest.number);
    if (a != null && b != null && Math.abs(a - b) <= 2) return `Next to ${nearest.number}`;
    return `Same floor as ${nearest.number}`;
  }
  return `Near floor ${nearest.floor}`;
}

/** Rank free rooms of one slot toward rooms already chosen for the party. */
export function rankNearbyRooms(
  candidates: readonly NearbyRoomRef[],
  anchors: readonly NearbyRoomRef[],
  limit = 3,
): NearbySuggestion[] {
  const anchorIds = new Set(anchors.map((a) => a.id));
  return candidates
    .filter((room) => !anchorIds.has(room.id))
    .map((room) => {
      const nearest =
        anchors.length === 0
          ? 0
          : Math.min(...anchors.map((anchor) => distanceTo(room, anchor)));
      return {
        room,
        score: 400 - nearest + hkBonus(room.hkStatus),
        reason: nearbyReason(room, anchors),
      };
    })
    .sort((a, b) => b.score - a.score || a.room.number.localeCompare(b.room.number))
    .slice(0, Math.max(0, limit));
}

function partySpread(picked: readonly NearbyRoomRef[]): number {
  let spread = 0;
  for (let i = 1; i < picked.length; i += 1) {
    const room = picked[i]!;
    spread += Math.min(...picked.slice(0, i).map((anchor) => distanceTo(room, anchor)));
  }
  for (const room of picked) spread -= hkBonus(room.hkStatus) / 10;
  return spread;
}

/**
 * Predict one nearby room per slot. Tries each first-slot room as the seed,
 * then fills later slots with the nearest free room of that type.
 * Returns null when any slot has no free room.
 */
export function predictNearbyPartySet(
  slots: readonly { candidates: readonly NearbyRoomRef[] }[],
): NearbyRoomRef[] | null {
  if (slots.length === 0) return null;
  const seeds = slots[0]?.candidates ?? [];
  let best: NearbyRoomRef[] | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const seed of seeds) {
    const picked: NearbyRoomRef[] = [seed];
    let complete = true;
    for (const slot of slots.slice(1)) {
      const next = rankNearbyRooms(slot.candidates, picked, 1)[0]?.room;
      if (!next) {
        complete = false;
        break;
      }
      picked.push(next);
    }
    if (!complete) continue;
    const score = partySpread(picked);
    if (score < bestScore) {
      bestScore = score;
      best = picked;
    }
  }
  return best;
}

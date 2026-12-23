import { createHash } from "node:crypto";

type FolioLineLike = { folioId: string; description: string; net: number };

/* Desk package nights ("Room · <type> · <date>"), night-audit posts, and their reversals. */
const ROOM_NIGHT_DESC = /^(Reversal · )?(Night audit room · |Room · )/;

/** Net room-night amount already on the booking's folios for one stay date (reversals netted). */
export function roomNightNetForDate(
  lines: readonly FolioLineLike[],
  folioIds: ReadonlySet<string>,
  businessDate: string,
): number {
  let net = 0;
  for (const l of lines) {
    if (!folioIds.has(l.folioId)) continue;
    if (!ROOM_NIGHT_DESC.test(l.description)) continue;
    if (!l.description.includes(businessDate)) continue;
    net += l.net;
  }
  return Math.round(net * 100) / 100;
}

/**
 * Which booking lines still need a night-audit room charge for `businessDate`.
 * Each positive room night already posted (desk package or prior audit) covers one line.
 */
export function bookingLinesNeedingRoomNight<T extends { id: string; netAmount?: number | null }>(
  bookingLines: readonly T[],
  alreadyNet: number,
): T[] {
  let remaining = alreadyNet;
  const out: T[] = [];
  for (const line of bookingLines) {
    const net = line.netAmount ?? 0;
    if (net <= 0) continue;
    if (remaining > 0.5) {
      remaining = Math.max(0, remaining - net);
      continue;
    }
    out.push(line);
  }
  return out;
}

/** Same booking line + date always yields the same key, so a re-run replays instead of re-posting. */
export function nightAuditRoomIdempotencyKey(bookingLineId: string, businessDate: string): string {
  const hex = createHash("sha256").update(`night-audit-room:${bookingLineId}:${businessDate}`).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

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

type ScheduledLine = {
  netAmount?: number | null;
  dailyPlans?: readonly { date: string; nightlyNet: number; focReason?: string }[];
};

/** Billing modes where the room night is never charged (FOC, room-FOC, house use). */
const ROOM_FREE_MODES = new Set(["complementary", "room_foc", "no_bill"]);

/**
 * Room net the schedule says this line owes for `businessDate`.
 * A saved per-night plan wins over the line rate, so FOC nights (Nu 0) and
 * mid-stay rate changes are respected.
 */
export function scheduledRoomNet(
  line: ScheduledLine,
  businessDate: string,
  billingMode: string | undefined,
): number {
  if (billingMode && ROOM_FREE_MODES.has(billingMode)) return 0;
  const plan = line.dailyPlans?.find((p) => p.date === businessDate);
  if (plan) return plan.focReason ? 0 : Math.max(0, plan.nightlyNet);
  return Math.max(0, line.netAmount ?? 0);
}

/**
 * Same booking line + date (+ generation) always yields the same key, so a re-run replays instead
 * of re-posting. Bump `generation` after a night-audit line was reversed so the night can post again.
 */
export function nightAuditRoomIdempotencyKey(
  bookingLineId: string,
  businessDate: string,
  generation = 0,
): string {
  const seed =
    generation > 0
      ? `night-audit-room:${bookingLineId}:${businessDate}:g${generation}`
      : `night-audit-room:${bookingLineId}:${businessDate}`;
  const hex = createHash("sha256").update(seed).digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

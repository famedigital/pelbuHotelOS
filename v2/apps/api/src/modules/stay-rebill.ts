/**
 * Mid-stay rebill: change the per-night schedule (rate, meal plan, extra bed, free night)
 * and fix only the nights that changed — reverse the old night lines, post the new ones and
 * save `booking_lines.daily_plans` in one Postgres transaction. Shared with early departure.
 */
import { earlyDeparturePlan, permission } from "@hos-v2/domain";
import { getDb, queryParams, rebillNightsPersist, type FoDailyPlan, type RebillLegInput } from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandContext,
  type CommandResult,
} from "../platform/command.js";
import {
  derivedIdempotencyKey,
  findReversalOf,
  isReversalLine,
  type MemFolioLine,
} from "../platform/folio-lines.js";
import { store, type BookingRow, type FolioRow } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";
import { quoteLineNet, reversePostedLine } from "./wave-c.js";

/** Memory/demo fallback when Postgres has no property extra-bed rate. */
export const EXTRA_BED_NIGHTLY_NET = 1500;

async function propertyExtraBedRate(propertyId: string): Promise<number | null> {
  if (!getDb()) return EXTRA_BED_NIGHTLY_NET;
  const rows = await queryParams<{ extra_bed_rate: string }>(
    `SELECT extra_bed_rate::text
       FROM v2.properties
      WHERE id = $1::uuid`,
    [propertyId],
  );
  const rate = Number(rows[0]?.extra_bed_rate);
  if (!Number.isFinite(rate) || rate < 0) return null;
  return rate;
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const rebillNightSchema = z.object({
  date: dateSchema,
  mealPlan: z.enum(["EP", "CP", "MAP", "AP"]),
  /** Room net for this night (0 with focReason = free night). */
  nightlyNet: z.number().min(0).max(10_000_000),
  /** Meal net for this night (desk prices from property meal-plan rates × pax). */
  mealNet: z.number().min(0).max(10_000_000).default(0),
  extraBed: z.boolean().optional(),
  extraBedNet: z.number().min(0).max(1_000_000).optional(),
  focReason: z.string().trim().min(2).max(200).optional(),
  /** Room type billed for this night (room move / upgrade from a date). */
  roomTypeId: z.string().uuid().optional(),
});

export type RebillNight = z.infer<typeof rebillNightSchema>;

type Component = "room" | "meal" | "extra";

type Target = {
  component: Component;
  date: string;
  net: number;
  description: string;
  kind: string;
  /** Desk asked for this room type on this night — a label change alone re-bills the night. */
  typeExplicit?: boolean;
};

export type RebillLineAck = {
  id: string;
  folioId: string;
  kind: string;
  description: string;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  totalAmount: number;
  stream: "master" | "personal";
  serviceDate: string | null;
};

export type RebillResult = {
  bookingId: string;
  bookingLineId: string;
  changedDates: string[];
  reversed: (RebillLineAck & { originalLineId: string })[];
  posted: RebillLineAck[];
  balances: { folioId: string; balance: number }[];
  dailyPlans: FoDailyPlan[];
  checkOut: string;
};

const ROOM_FREE_MODES = new Set(["complementary", "room_foc", "no_bill"]);
const ALL_FREE_MODES = new Set(["complementary", "no_bill"]);

/** Which per-night package part a folio line bills for `date` (room · meal · extra bed), if any. */
export function nightComponentOf(description: string, date: string): Component | null {
  return componentOf(description, date);
}

function componentOf(description: string, date: string): Component | null {
  const tail = ` · ${date}`;
  if (description === `Night audit room${tail}`) return "room";
  if (description === `Extra bed${tail}`) return "extra";
  if (!description.endsWith(tail)) return null;
  if (description.startsWith("Room · ")) return "room";
  const lower = description.toLowerCase();
  if (lower.startsWith("meal plan ") || lower.endsWith(` meal plan${tail}`)) return "meal";
  return null;
}

function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d < end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function roomTypeName(propertyId: string, roomTypeId: string): string {
  const t = store.roomTypes.find((r) => r.id === roomTypeId && r.propertyId === propertyId);
  return t?.name ?? t?.code ?? "Room";
}

function packageFolio(booking: BookingRow, folios: FolioRow[]): FolioRow | undefined {
  const agency = folios.find((f) => f.payerType === "agent");
  const guest = folios.find((f) => f.payerType === "guest");
  const agencyFirst =
    Boolean(booking.groupId) || booking.source === "agent" || booking.source === "agent_portal";
  return agencyFirst && agency ? agency : guest ?? agency;
}

function streamFor(folio: FolioRow): "master" | "personal" {
  return folio.payerType === "agent" ? "master" : "personal";
}

function targetsFor(
  booking: BookingRow,
  baseRoomTypeId: string,
  night: RebillNight,
  fallbackExtraBedNet: number,
): Target[] {
  const mode = booking.billingMode ?? "standard";
  const roomNet = ROOM_FREE_MODES.has(mode) || night.focReason ? 0 : night.nightlyNet;
  const mealNet = ALL_FREE_MODES.has(mode) || night.mealPlan === "EP" ? 0 : night.mealNet;
  const extraNet =
    ALL_FREE_MODES.has(mode) || !night.extraBed
      ? 0
      : night.extraBedNet ?? fallbackExtraBedNet;
  const typeName = roomTypeName(booking.propertyId, night.roomTypeId ?? baseRoomTypeId);
  return [
    {
      component: "room",
      date: night.date,
      net: roomNet,
      description: `Room · ${typeName} · ${night.date}`,
      kind: "room",
      ...(night.roomTypeId ? { typeExplicit: true } : {}),
    },
    {
      component: "meal",
      date: night.date,
      net: mealNet,
      description: `${night.mealPlan} meal plan · ${night.date}`,
      kind: "fb",
    },
    {
      component: "extra",
      date: night.date,
      net: extraNet,
      description: `Extra bed · ${night.date}`,
      kind: "room",
    },
  ];
}

function zeroTargets(date: string): Target[] {
  return (["room", "meal", "extra"] as const).map((component) => ({
    component,
    date,
    net: 0,
    description: "",
    kind: component === "meal" ? "fb" : "room",
  }));
}

export type RebillCoreInput = {
  propertyId: string;
  bookingId: string;
  idempotencyKey: string;
  reason: string;
  /** Full schedule for every kept night of the stay. */
  nights: RebillNight[];
  /** Nights leaving the stay (early departure) — every line on them is reversed. */
  dropDates?: string[];
  /** New check-out date (early departure). */
  checkOut?: string;
  /** Extra charges posted in the same transaction (early-departure fee). */
  extraPosts?: { description: string; netAmount: number; kind: string; serviceDate: string }[];
};

/** Plan + persist + apply. Nothing in memory changes unless Postgres committed. */
export async function rebillNightsCore(
  input: RebillCoreInput,
  ctx: CommandContext,
): Promise<CommandResult<RebillResult>> {
  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (["cancelled", "no_show", "expired"].includes(booking.status)) {
    return { ok: false, error: `Cannot rebill a ${booking.status} stay`, code: "STATE" };
  }
  if (booking.lines.length !== 1) {
    return {
      ok: false,
      error: "This booking has several room lines — change each room's stay separately",
      code: "STATE",
    };
  }
  const line = booking.lines[0]!;
  const checkOut = input.checkOut ?? booking.checkOut;
  const stayDates = datesBetween(booking.checkIn, checkOut);
  const seen = new Set<string>();
  for (const n of input.nights) {
    if (seen.has(n.date)) return { ok: false, error: `Night ${n.date} listed twice`, code: "VALIDATION" };
    seen.add(n.date);
    if (!stayDates.includes(n.date)) {
      return { ok: false, error: `Night ${n.date} is outside the stay`, code: "VALIDATION" };
    }
    if (n.roomTypeId && !store.roomTypes.some((t) => t.id === n.roomTypeId && t.propertyId === input.propertyId)) {
      return { ok: false, error: "Room type not found for this property", code: "VALIDATION" };
    }
  }
  if (stayDates.some((d) => !seen.has(d))) {
    return { ok: false, error: "Schedule must cover every night of the stay", code: "VALIDATION" };
  }

  const folios = store.folios.filter(
    (f) => f.bookingId === booking.id && f.propertyId === input.propertyId,
  );
  const folioIds = new Set(folios.map((f) => f.id));
  const active = store.folioLines.filter(
    (l) =>
      folioIds.has(l.folioId) &&
      !isReversalLine(l) &&
      !findReversalOf(store.folioLines, l),
  );
  const prop = store.ensureDemoProperty(input.propertyId);
  const billsFolio = booking.status === "checked_in" || booking.status === "checked_out";
  /* Desk package mode posts every night at check-in; night-audit mode posts room nights one by one. */
  const packageMode = active.some((l) =>
    stayDates.concat(input.dropDates ?? []).some((d) => {
      const c = componentOf(l.description, d);
      return c !== null && !l.description.startsWith("Night audit room");
    }),
  );

  const targets: Target[] = [];
  /* Bill label follows the room actually held that night (moved from a date). */
  const typeOnNight = (date: string): string => {
    const a = store.assignments.find(
      (x) => x.bookingLineId === line.id && x.active && x.stayDate === date,
    );
    const room = a ? store.rooms.find((r) => r.id === a.roomId) : undefined;
    return room?.roomTypeId ?? line.roomTypeId;
  };
  const fallbackExtraBedNet = await propertyExtraBedRate(input.propertyId);
  if (fallbackExtraBedNet == null) {
    return { ok: false, error: "Property extra-bed rate is missing", code: "STATE" };
  }
  for (const n of input.nights) {
    targets.push(...targetsFor(booking, typeOnNight(n.date), n, fallbackExtraBedNet));
  }
  for (const d of input.dropDates ?? []) targets.push(...zeroTargets(d));

  const reversals: (RebillLegInput & { originalLineId: string })[] = [];
  const posts: RebillLegInput[] = [];
  const changedDates = new Set<string>();
  const defaultFolio = packageFolio(booking, folios);

  if (billsFolio) {
    for (const t of targets) {
      const current = active.filter((l) => componentOf(l.description, t.date) === t.component);
      const auditOnly = !packageMode && (t.component !== "room" || t.date >= prop.currentBusinessDate);
      if (auditOnly && current.length === 0) continue;
      const currentNet = current.reduce((s, l) => s + l.net, 0);
      const unchanged =
        t.net === 0
          ? Math.abs(currentNet) < 0.005
          : current.length === 1 &&
            Math.abs(current[0]!.net - t.net) < 0.005 &&
            (t.component === "extra" ||
              current[0]!.description === t.description ||
              (t.component === "room" && !t.typeExplicit));
      if (unchanged) continue;
      changedDates.add(t.date);
      for (const orig of current) {
        const folio = folios.find((f) => f.id === orig.folioId);
        if (!folio) continue;
        const rev = reversePostedLine(orig, input.propertyId);
        reversals.push({
          id: crypto.randomUUID(),
          originalLineId: orig.id,
          folioId: orig.folioId,
          kind: "adjustment",
          description: `Reversal · ${orig.description} · ${input.reason}`,
          netAmount: rev.netAmount,
          scAmount: rev.scAmount,
          gstAmount: rev.gstAmount,
          totalAmount: rev.totalAmount,
          idempotencyKey: derivedIdempotencyKey(input.idempotencyKey, `rev:${orig.id}`),
          serviceDate: t.date,
        });
      }
      if (t.net > 0 && !(auditOnly && t.component === "room" && t.date >= prop.currentBusinessDate)) {
        const folioId = current[0]?.folioId ?? defaultFolio?.id;
        if (!folioId) return { ok: false, error: "No open folio for this stay", code: "STATE" };
        const tax = quoteLineNet(input.propertyId, t.net, t.kind);
        posts.push({
          id: crypto.randomUUID(),
          folioId,
          kind: t.kind,
          description: t.description,
          netAmount: tax.amountBtn,
          scAmount: tax.serviceChargeBtn,
          gstAmount: tax.gstBtn,
          totalAmount: tax.totalBtn,
          idempotencyKey: derivedIdempotencyKey(input.idempotencyKey, `post:${t.component}:${t.date}`),
          serviceDate: t.date,
        });
      }
    }
    for (const [i, x] of (input.extraPosts ?? []).entries()) {
      if (x.netAmount <= 0) continue;
      if (!defaultFolio) return { ok: false, error: "No open folio for this stay", code: "STATE" };
      const tax = quoteLineNet(input.propertyId, x.netAmount, x.kind);
      posts.push({
        id: crypto.randomUUID(),
        folioId: defaultFolio.id,
        kind: x.kind,
        description: x.description,
        netAmount: tax.amountBtn,
        scAmount: tax.serviceChargeBtn,
        gstAmount: tax.gstBtn,
        totalAmount: tax.totalBtn,
        idempotencyKey: derivedIdempotencyKey(input.idempotencyKey, `extra:${i}`),
        serviceDate: x.serviceDate,
      });
    }
  }

  const touchedFolios = new Set([...reversals, ...posts].map((l) => l.folioId));
  for (const id of touchedFolios) {
    const f = folios.find((x) => x.id === id);
    if (!f || f.status !== "open") {
      return { ok: false, error: "The bill for this stay is closed — reopen it first", code: "STATE" };
    }
  }

  const dailyPlans: FoDailyPlan[] = [...input.nights]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((n) => ({
      date: n.date,
      mealPlan: n.mealPlan,
      nightlyNet: n.focReason ? 0 : n.nightlyNet,
      ...(n.extraBed ? { extraBed: true } : {}),
      ...(n.focReason ? { focReason: n.focReason } : {}),
    }));
  const mealPlan = dailyPlans[0]?.mealPlan ?? line.mealPlan;

  const db = getDb();
  if (db) {
    const persisted = await rebillNightsPersist(db, {
      propertyId: input.propertyId,
      bookingId: booking.id,
      bookingLineId: line.id,
      folioIds: [...touchedFolios],
      reversals,
      posts,
      dailyPlans,
      mealPlan,
      checkOut: input.checkOut && input.checkOut !== booking.checkOut ? input.checkOut : null,
      postedByStaffId: z.string().uuid().safeParse(ctx.actor.staffId).success ? ctx.actor.staffId : null,
    });
    if (!persisted.ok) {
      const msg =
        persisted.error === "REBILL_FOLIO_NOT_OPEN"
          ? "The bill for this stay is closed — reopen it first"
          : persisted.error;
      return { ok: false, error: msg, code: "PERSIST" };
    }
  }

  const ack = (l: RebillLegInput): RebillLineAck => {
    const folio = folios.find((f) => f.id === l.folioId)!;
    return {
      id: l.id,
      folioId: l.folioId,
      kind: l.kind,
      description: l.description,
      netAmount: l.netAmount,
      scAmount: l.scAmount,
      gstAmount: l.gstAmount,
      totalAmount: l.totalAmount,
      stream: streamFor(folio),
      serviceDate: l.serviceDate,
    };
  };
  for (const r of reversals) {
    const mem: MemFolioLine = {
      id: r.id,
      folioId: r.folioId,
      propertyId: input.propertyId,
      description: r.description,
      net: r.netAmount,
      scAmount: r.scAmount,
      gstAmount: r.gstAmount,
      totalAmount: r.totalAmount,
      sourceType: "reversal",
      sourceId: r.originalLineId,
      idempotencyKey: r.idempotencyKey,
    };
    store.folioLines.push(mem);
  }
  for (const p of posts) {
    const folio = folios.find((f) => f.id === p.folioId)!;
    store.folioLines.push({
      id: p.id,
      folioId: p.folioId,
      propertyId: input.propertyId,
      description: p.description,
      net: p.netAmount,
      scAmount: p.scAmount,
      gstAmount: p.gstAmount,
      totalAmount: p.totalAmount,
      sourceType: p.kind,
      sourceId: p.id,
      stream: streamFor(folio),
      idempotencyKey: p.idempotencyKey,
    });
  }
  for (const f of folios) {
    if (!touchedFolios.has(f.id)) continue;
    const delta = [...reversals, ...posts]
      .filter((l) => l.folioId === f.id)
      .reduce((s, l) => s + l.totalAmount, 0);
    f.balance = Math.round((f.balance + delta) * 100) / 100;
    ctx.emit({
      type: "folio.balance_changed",
      aggregateType: "folio",
      aggregateId: f.id,
      payload: { delta: Math.round(delta * 100) / 100, balance: f.balance, rebill: true },
    });
  }
  line.dailyPlans = dailyPlans;
  line.mealPlan = mealPlan;
  if (input.checkOut) {
    booking.checkOut = input.checkOut;
    for (const a of store.assignments) {
      if (a.bookingLineId === line.id && a.active && a.stayDate >= input.checkOut) a.active = false;
    }
  }

  ctx.audit({
    action: "stay.rebillNights",
    entityType: "booking",
    entityId: booking.id,
    reason: input.reason,
    after: {
      changedDates: [...changedDates].sort(),
      reversed: reversals.length,
      posted: posts.length,
      checkOut: booking.checkOut,
    },
  });

  return {
    ok: true,
    data: {
      bookingId: booking.id,
      bookingLineId: line.id,
      changedDates: [...changedDates].sort(),
      reversed: reversals.map((r) => ({ ...ack(r), originalLineId: r.originalLineId })),
      posted: posts.map(ack),
      balances: folios.map((f) => ({ folioId: f.id, balance: f.balance })),
      dailyPlans,
      checkOut: booking.checkOut,
    },
  };
}

const rebillSchema = z.object({
  propertyId: z.string().uuid(),
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(2).max(200),
  nights: z.array(rebillNightSchema).min(1).max(120),
  idempotencyKey: idempotencyKeySchema,
});

const earlyDepartureSchema = z.object({
  propertyId: z.string().uuid(),
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(2).max(200),
  /** Schedule for the nights the guest actually stayed (desk prices meals). */
  nights: z.array(rebillNightSchema).min(1).max(120),
  /** Optional early-departure fee (net, SC + GST per property). */
  feeNet: z.number().min(0).max(10_000_000).default(0),
  idempotencyKey: idempotencyKeySchema,
});

/**
 * Guest leaves before the booked check-out: move check-out to today (business date), reverse
 * every line on the unused nights (both bills), post the optional fee, release the room — one
 * transaction. The desk then runs the normal checkout (settle + close).
 */
registerCommand("reservations.earlyDeparture", async (raw, ctx) => {
  const input = earlyDepartureSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  if (booking.status !== "checked_in") {
    return { ok: false, error: "Only an in-house stay can leave early", code: "STATE" };
  }
  const plan = earlyDeparturePlan(
    booking.checkIn,
    booking.checkOut,
    store.ensureDemoProperty(input.propertyId).currentBusinessDate,
  );
  if (!plan.ok) return { ok: false, error: plan.error, code: "STATE" };
  const newCheckOut = plan.checkOut;
  const dropDates = plan.unusedNights;
  return rebillNightsCore(
    {
      propertyId: input.propertyId,
      bookingId: input.bookingId,
      idempotencyKey: input.idempotencyKey,
      reason: `Early departure · ${input.reason}`,
      nights: input.nights,
      dropDates,
      checkOut: newCheckOut,
      extraPosts:
        input.feeNet > 0
          ? [
              {
                description: `Early departure fee · ${input.reason}`,
                netAmount: input.feeNet,
                kind: "fee_early_departure",
                serviceDate: newCheckOut,
              },
            ]
          : [],
    },
    ctx,
  );
});

registerCommand("stay.rebillNights", async (raw, ctx) => {
  const input = rebillSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return rebillNightsCore(input, ctx);
});

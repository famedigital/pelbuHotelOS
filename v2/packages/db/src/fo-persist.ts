/**
 * Front-office durable writes into schema v2 when DATABASE_URL is bound.
 * Memory store remains the fast path; these functions dual-write for restart survival.
 * SOURCE-MAP: REINVENT — schema v2 bookings/folios/folio_lines/payments.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import { withSqlTransaction, type Db } from "./client.js";
import {
  agents,
  bookingLines,
  bookings,
  folioLines,
  folios,
  groups,
  guests,
  organizations,
  payments,
  properties,
  roomAssignments,
  roomBlocks,
  roomHolds,
  rooms,
  roomTypes,
} from "./schema.js";

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

function isoCreatedAt(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

/**
 * A unique hit on `(property_id, idempotency_key)` is only a replay when the stored
 * row is the same posting; anything else is a key collision and must fail closed.
 */
async function folioLineReplayMatches(
  db: Db,
  input: { propertyId: string; idempotencyKey: string; folioId: string; totalAmount: number },
): Promise<boolean> {
  const rows = await db
    .select({ folioId: folioLines.folioId, totalAmount: folioLines.totalAmount })
    .from(folioLines)
    .where(
      and(
        eq(folioLines.propertyId, input.propertyId),
        eq(folioLines.idempotencyKey, input.idempotencyKey),
      ),
    )
    .limit(1);
  const row = rows[0];
  return Boolean(
    row &&
      row.folioId === input.folioId &&
      Math.abs(Number(row.totalAmount) - input.totalAmount) < 0.005,
  );
}

export type BookingBillingMode = "standard" | "complementary" | "room_foc" | "no_bill";

function normalizeBillingMode(
  raw: string | null | undefined,
  notes: string | null | undefined,
): BookingBillingMode {
  if (raw === "complementary" || raw === "room_foc" || raw === "no_bill" || raw === "standard") {
    return raw;
  }
  const n = notes?.toLowerCase() ?? "";
  if (
    n.includes("foc complementary") ||
    n.includes("complementary — do not issue tax invoice") ||
    n.includes("complementary - do not issue tax invoice")
  ) {
    return "complementary";
  }
  return "standard";
}

async function ensureProperty(db: Db, propertyId: string): Promise<void> {
  const existing = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (existing[0]?.id) return;

  /* Bootstrap only for brand-new propertyIds (dev/tests) — never invent orgs for live tenants. */
  const orgId = "00000000-0000-4000-8000-0000000000a1";
  await db
    .insert(organizations)
    .values({ id: orgId, name: "Demo Org" })
    .onConflictDoNothing();
  const today = new Date().toISOString().slice(0, 10);
  await db
    .insert(properties)
    .values({
      id: propertyId,
      organizationId: orgId,
      name: "Demo Hotel",
      slug: `demo-${propertyId.slice(0, 8)}`,
      currentBusinessDate: today,
    })
    .onConflictDoNothing();
}

/**
 * Agency label → agent row in the same property. Case/space-insensitive exact name only;
 * ambiguous or unknown names stay unlinked rather than guessing a payer.
 */
export async function resolveAgentIdByName(
  db: Db,
  propertyId: string,
  agencyName: string,
): Promise<string | null> {
  const name = agencyName.trim().replace(/\s+/g, " ").toLowerCase();
  if (!name) return null;
  const rows = await db
    .select({ id: agents.id })
    .from(agents)
    .where(
      and(
        eq(agents.propertyId, propertyId),
        sql`lower(regexp_replace(btrim(${agents.name}), '\s+', ' ', 'g')) = ${name}`,
      ),
    )
    .limit(2);
  return rows.length === 1 ? rows[0]!.id : null;
}

export async function createReservationPersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    lineId: string;
    folioId: string;
    agencyFolioId?: string;
    guestId: string;
    guestName: string;
    confirmationNo: string;
    status: string;
    checkIn: string;
    checkOut: string;
    roomTypeId: string;
    ratePlanId: string | null;
    mealPlan: string;
    source: string;
    groupId: string | null;
    netAmount: number | null;
    roomTypeCode?: string;
    roomTypeName?: string;
    /** Group label when the group row does not exist yet — never the lead guest name. */
    groupName?: string | null;
    guestNationality?: string | null;
    guestPhone?: string | null;
    adults?: number | null;
    children?: number | null;
    agentId?: string | null;
    agencyName?: string | null;
    actor?: string;
  },
): Promise<{ ok: true; agentId: string | null } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    let agentId: string | null = input.agentId ?? null;
    if (agentId) {
      const agent = await db
        .select({ id: agents.id })
        .from(agents)
        .where(and(eq(agents.id, agentId), eq(agents.propertyId, input.propertyId)))
        .limit(1);
      if (!agent[0]) return { ok: false, error: "AGENT_NOT_IN_PROPERTY" };
    } else if (input.agencyName?.trim()) {
      agentId = await resolveAgentIdByName(db, input.propertyId, input.agencyName);
    }
    const typeOwner = await db
      .select({ propertyId: roomTypes.propertyId })
      .from(roomTypes)
      .where(eq(roomTypes.id, input.roomTypeId))
      .limit(1);
    if (typeOwner[0] && typeOwner[0].propertyId !== input.propertyId) {
      return { ok: false, error: "ROOM_TYPE_NOT_IN_PROPERTY" };
    }
    await db.transaction(async (tx) => {
      await tx
        .insert(roomTypes)
        .values({
          id: input.roomTypeId,
          propertyId: input.propertyId,
          code: input.roomTypeCode ?? "DLX-K",
          name: input.roomTypeName ?? "Deluxe King",
          baseOccupancy: 2,
        })
        .onConflictDoNothing();
      await tx
        .insert(guests)
        .values({
          id: input.guestId,
          propertyId: input.propertyId,
          fullName: input.guestName,
          nationality: input.guestNationality ?? null,
          phone: input.guestPhone ?? null,
        })
        .onConflictDoNothing();
      if (input.groupId) {
        await tx
          .insert(groups)
          .values({
            id: input.groupId,
            propertyId: input.propertyId,
            name: input.groupName?.trim() || input.agencyName?.trim() || `Group ${input.confirmationNo}`,
            agentId,
          })
          .onConflictDoNothing();
        if (agentId) {
          await tx
            .update(groups)
            .set({ agentId })
            .where(
              and(
                eq(groups.id, input.groupId),
                eq(groups.propertyId, input.propertyId),
                sql`${groups.agentId} IS NULL`,
              ),
            );
        }
      }
      await tx.insert(bookings).values({
        id: input.bookingId,
        propertyId: input.propertyId,
        confirmationNo: input.confirmationNo,
        status: input.status,
        guestId: input.guestId,
        groupId: input.groupId,
        agentId,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        source: input.source,
        adults: input.adults ?? null,
        children: input.children ?? null,
      });
      if (agentId || input.agencyName?.trim()) {
        await tx.execute(sql`
          INSERT INTO v2.booking_logistics (booking_id, property_id, agent_id, agency_name, updated_by)
          VALUES (${input.bookingId}::uuid, ${input.propertyId}::uuid, ${agentId}::uuid,
                  ${input.agencyName?.trim() || null}, ${input.actor ?? "system"})
          ON CONFLICT (booking_id) DO NOTHING`);
      }
      await tx.insert(bookingLines).values({
        id: input.lineId,
        propertyId: input.propertyId,
        bookingId: input.bookingId,
        roomTypeId: input.roomTypeId,
        ratePlanId: input.ratePlanId,
        netAmount: input.netAmount != null ? money(input.netAmount) : null,
        mealPlan: input.mealPlan,
      });
      await tx.insert(folios).values({
        id: input.folioId,
        propertyId: input.propertyId,
        bookingId: input.bookingId,
        payerType: "guest",
        guestId: input.guestId,
        status: "open",
      });
      if (input.agencyFolioId) {
        await tx.insert(folios).values({
          id: input.agencyFolioId,
          propertyId: input.propertyId,
          bookingId: input.bookingId,
          payerType: "agent",
          agentId,
          status: "open",
        });
      }
    });
    return { ok: true, agentId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    /* Unique collision is not success — caller must retry with a fresh confirmation. */
    console.error("[fo-persist] createReservationPersist failed", { err: msg });
    return { ok: false, error: "FO_CREATE_PERSIST_FAILED" };
  }
}

export async function ensureAgencyFolioPersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    agencyFolioId: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.insert(folios).values({
      id: input.agencyFolioId,
      propertyId: input.propertyId,
      bookingId: input.bookingId,
      payerType: "agent",
      status: "open",
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg)) return { ok: true };
    console.error("[fo-persist] ensureAgencyFolioPersist failed", { err: msg });
    return { ok: false, error: "FO_AGENCY_FOLIO_PERSIST_FAILED" };
  }
}

export async function updateBookingStatusPersist(
  db: Db,
  input: { propertyId: string; bookingId: string; status: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db
      .update(bookings)
      .set({ status: input.status, version: sql`${bookings.version} + 1` })
      .where(
        and(
          eq(bookings.id, input.bookingId),
          eq(bookings.propertyId, input.propertyId),
        ),
      );
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] updateBookingStatusPersist failed", { err: msg });
    return { ok: false, error: "FO_STATUS_PERSIST_FAILED" };
  }
}

/**
 * Cancel a pre-arrival booking and free its room nights in one transaction.
 * Folio rows stay append-only for audit; this never deletes money history.
 */
export async function cancelBookingPersist(input: {
  propertyId: string;
  bookingId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await withSqlTransaction(async (tx) => {
      const locked = await tx<{ id: string; status: string }>(
        `SELECT id::text, status
           FROM v2.bookings
          WHERE id = $1::uuid AND property_id = $2::uuid
          FOR UPDATE`,
        [input.bookingId, input.propertyId],
      );
      const row = locked[0];
      if (!row) throw new Error("BOOKING_NOT_FOUND");
      if (row.status === "cancelled") return;
      if (row.status === "checked_in" || row.status === "checked_out") {
        throw new Error("BOOKING_NOT_CANCELLABLE");
      }
      await tx(
        `UPDATE v2.bookings
            SET status = 'cancelled', version = version + 1
          WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.bookingId, input.propertyId],
      );
      await tx(
        `UPDATE v2.room_assignments
            SET active = false, version = version + 1
          WHERE property_id = $1::uuid
            AND active
            AND booking_line_id IN (
              SELECT id FROM v2.booking_lines
               WHERE booking_id = $2::uuid AND property_id = $1::uuid
            )`,
        [input.propertyId, input.bookingId],
      );
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] cancelBookingPersist failed", {
      err: msg,
      propertyId: input.propertyId,
      bookingId: input.bookingId,
    });
    if (msg === "BOOKING_NOT_FOUND") return { ok: false, error: "BOOKING_NOT_FOUND" };
    if (msg === "BOOKING_NOT_CANCELLABLE") {
      return { ok: false, error: "BOOKING_NOT_CANCELLABLE" };
    }
    return { ok: false, error: "FO_CANCEL_PERSIST_FAILED" };
  }
}

/** Persist negotiated EP room net + meal plan on a booking line (pre-CI rate edits). */
export async function updateBookingLinePersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    lineId: string;
    netAmount?: number;
    mealPlan?: string;
    roomTypeId?: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (input.netAmount == null && input.mealPlan == null && input.roomTypeId == null) {
      return { ok: true };
    }
    const result = await db.transaction(async (tx) => {
      if (input.roomTypeId != null) {
        const owned = await tx
          .select({ id: roomTypes.id })
          .from(roomTypes)
          .where(and(eq(roomTypes.id, input.roomTypeId), eq(roomTypes.propertyId, input.propertyId)))
          .limit(1);
        if (!owned[0]) return "ROOM_TYPE_NOT_IN_PROPERTY" as const;
      }
      const updated = await tx
        .update(bookingLines)
        .set({
          ...(input.netAmount != null && Number.isFinite(input.netAmount)
            ? { netAmount: money(input.netAmount) }
            : {}),
          ...(input.mealPlan != null ? { mealPlan: input.mealPlan } : {}),
          ...(input.roomTypeId != null ? { roomTypeId: input.roomTypeId } : {}),
          version: sql`${bookingLines.version} + 1`,
        })
        .where(
          and(
            eq(bookingLines.id, input.lineId),
            eq(bookingLines.bookingId, input.bookingId),
            eq(bookingLines.propertyId, input.propertyId),
          ),
        )
        .returning({ id: bookingLines.id });
      return updated[0] ? ("ok" as const) : ("BOOKING_LINE_NOT_FOUND" as const);
    });
    if (result !== "ok") return { ok: false, error: result };
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] updateBookingLinePersist failed", { err: msg });
    return { ok: false, error: "FO_BOOKING_LINE_PERSIST_FAILED" };
  }
}

export async function updateBookingNotesPersist(
  db: Db,
  input: { propertyId: string; bookingId: string; notes: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db
      .update(bookings)
      .set({ notes: input.notes, version: sql`${bookings.version} + 1` })
      .where(
        and(
          eq(bookings.id, input.bookingId),
          eq(bookings.propertyId, input.propertyId),
        ),
      );
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] updateBookingNotesPersist failed", { err: msg });
    return { ok: false, error: "FO_NOTES_PERSIST_FAILED" };
  }
}

export async function updateBookingBillingModePersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    billingMode: BookingBillingMode;
    /** Full FOC: zero room rate and drop the meal plan so hydrate keeps Nu 0. */
    zeroPackageRate?: boolean;
    /** Room FOC: zero the room rate only; the meal plan keeps posting. */
    zeroRoomRate?: boolean;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(bookings)
        .set({
          billingMode: input.billingMode,
          version: sql`${bookings.version} + 1`,
        })
        .where(
          and(
            eq(bookings.id, input.bookingId),
            eq(bookings.propertyId, input.propertyId),
          ),
        );
      if (input.zeroPackageRate || input.zeroRoomRate) {
        await tx
          .update(bookingLines)
          .set({
            netAmount: money(0),
            ...(input.zeroPackageRate ? { mealPlan: "EP" } : {}),
            version: sql`${bookingLines.version} + 1`,
          })
          .where(
            and(
              eq(bookingLines.bookingId, input.bookingId),
              eq(bookingLines.propertyId, input.propertyId),
            ),
          );
      }
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] updateBookingBillingModePersist failed", {
      err: msg,
    });
    return { ok: false, error: "FO_BILLING_MODE_PERSIST_FAILED" };
  }
}

export async function upsertGuestPersist(
  db: Db,
  input: {
    propertyId: string;
    guestId: string;
    fullName: string;
    nationality?: string | null;
    phone?: string | null;
    email?: string | null;
    vip?: boolean;
    passportOrCid?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db
      .insert(guests)
      .values({
        id: input.guestId,
        propertyId: input.propertyId,
        fullName: input.fullName,
        nationality: input.nationality ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        vip: input.vip ?? false,
        passportOrCid: input.passportOrCid ?? null,
      })
      .onConflictDoUpdate({
        target: guests.id,
        set: {
          fullName: input.fullName,
          nationality: input.nationality ?? null,
          phone: input.phone ?? null,
          email: input.email ?? null,
          vip: input.vip ?? false,
          passportOrCid: input.passportOrCid ?? null,
          version: sql`${guests.version} + 1`,
        },
      });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] upsertGuestPersist failed", { err: msg });
    return { ok: false, error: "FO_GUEST_PERSIST_FAILED" };
  }
}

export async function updateBookingGuestRosterPersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    guestId: string | null;
    companionName: string | null;
    companionPassportOrCid: string | null;
    companionNationality: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db
      .update(bookings)
      .set({
        guestId: input.guestId,
        companionName: input.companionName,
        companionPassportOrCid: input.companionPassportOrCid,
        companionNationality: input.companionNationality,
        version: sql`${bookings.version} + 1`,
      })
      .where(
        and(
          eq(bookings.id, input.bookingId),
          eq(bookings.propertyId, input.propertyId),
        ),
      );
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] updateBookingGuestRosterPersist failed", {
      err: msg,
    });
    return { ok: false, error: "FO_ROSTER_PERSIST_FAILED" };
  }
}

export async function postChargePersist(
  db: Db,
  input: {
    propertyId: string;
    folioId: string;
    lineId: string;
    kind: string;
    description: string;
    netAmount: number;
    scAmount: number;
    gstAmount: number;
    totalAmount: number;
    idempotencyKey: string;
    /** Stay night the charge belongs to; trigger falls back to a date in the description, then the business date. */
    serviceDate?: string | null;
    postedByStaffId?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .select({ id: folios.id })
        .from(folios)
        .where(and(eq(folios.id, input.folioId), eq(folios.propertyId, input.propertyId)))
        .for("update");
      await tx.insert(folioLines).values({
        id: input.lineId,
        propertyId: input.propertyId,
        folioId: input.folioId,
        kind: input.kind,
        description: input.description,
        netAmount: money(input.netAmount),
        scAmount: money(input.scAmount),
        gstAmount: money(input.gstAmount),
        totalAmount: money(input.totalAmount),
        idempotencyKey: input.idempotencyKey,
        serviceDate: input.serviceDate ?? null,
        postedByStaffId: input.postedByStaffId ?? null,
      });
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg)) {
      if (await folioLineReplayMatches(db, input)) return { ok: true };
      console.error("[fo-persist] postChargePersist idempotency key collision", {
        folioId: input.folioId,
        description: input.description,
      });
      return { ok: false, error: "IDEMPOTENCY_KEY_CONFLICT" };
    }
    console.error("[fo-persist] postChargePersist failed", { err: msg });
    return { ok: false, error: "FO_CHARGE_PERSIST_FAILED" };
  }
}

export async function postPaymentPersist(
  db: Db,
  input: {
    propertyId: string;
    folioId: string;
    paymentId: string;
    method: string;
    amount: number;
    idempotencyKey: string;
    postedByStaffId?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .select({ id: folios.id })
        .from(folios)
        .where(and(eq(folios.id, input.folioId), eq(folios.propertyId, input.propertyId)))
        .for("update");
      await tx.insert(payments).values({
        id: input.paymentId,
        propertyId: input.propertyId,
        folioId: input.folioId,
        method: input.method,
        amount: money(input.amount),
        idempotencyKey: input.idempotencyKey,
        postedByStaffId: input.postedByStaffId ?? null,
      });
      await tx.insert(folioLines).values({
        id: input.paymentId,
        propertyId: input.propertyId,
        folioId: input.folioId,
        kind: "payment",
        description: `Payment · ${input.method}`,
        netAmount: money(-input.amount),
        scAmount: money(0),
        gstAmount: money(0),
        totalAmount: money(-input.amount),
        idempotencyKey: input.idempotencyKey,
        postedByStaffId: input.postedByStaffId ?? null,
      });
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg)) {
      const replay = await folioLineReplayMatches(db, {
        propertyId: input.propertyId,
        idempotencyKey: input.idempotencyKey,
        folioId: input.folioId,
        totalAmount: -Math.round(input.amount * 100) / 100,
      });
      if (replay) return { ok: true };
      console.error("[fo-persist] postPaymentPersist idempotency key collision", {
        folioId: input.folioId,
        amount: input.amount,
      });
      return { ok: false, error: "IDEMPOTENCY_KEY_CONFLICT" };
    }
    console.error("[fo-persist] postPaymentPersist failed", { err: msg });
    return { ok: false, error: "FO_PAYMENT_PERSIST_FAILED" };
  }
}

export type CloseBusinessDayResult =
  | { ok: true; alreadyClosed: boolean; nextDate: string; snapshotId: string | null }
  | { ok: false; error: string; currentBusinessDate?: string };

type CloseDayRow =
  | { ok: true; alreadyClosed?: boolean; nextDate: string; snapshotId?: string }
  | { ok: false; code: string; currentBusinessDate?: string };

function parseCloseDayRow(raw: unknown): CloseDayRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const optStr = (v: unknown) => (typeof v === "string" ? v : undefined);
  if (r.ok === true && typeof r.nextDate === "string") {
    return {
      ok: true,
      alreadyClosed: r.alreadyClosed === true,
      nextDate: r.nextDate,
      snapshotId: optStr(r.snapshotId),
    };
  }
  if (r.ok === false && typeof r.code === "string") {
    return { ok: false, code: r.code, currentBusinessDate: optStr(r.currentBusinessDate) };
  }
  return null;
}

/**
 * Freeze the day's figures into v2.day_close_snapshots and roll the business date,
 * in one transaction under a property row lock (v2.close_business_day).
 */
export async function closeBusinessDayPersist(
  db: Db,
  input: { propertyId: string; businessDate: string; actorStaffId: string | null },
): Promise<CloseBusinessDayResult> {
  try {
    await ensureProperty(db, input.propertyId);
    const rows = await db.execute(sql`
      select v2.close_business_day(
        ${input.propertyId}::uuid,
        ${input.businessDate}::date,
        ${input.actorStaffId}::uuid
      ) as result`);
    const r = parseCloseDayRow(rows[0]?.result);
    if (!r) {
      console.error("[fo-persist] closeBusinessDayPersist unexpected result", {
        propertyId: input.propertyId,
      });
      return { ok: false, error: "FO_DAY_CLOSE_RESULT_INVALID" };
    }
    if (!r.ok) {
      return {
        ok: false,
        error: r.code === "DATE_MISMATCH" ? "BUSINESS_DATE_MISMATCH" : `FO_DAY_CLOSE_${r.code}`,
        currentBusinessDate: r.currentBusinessDate,
      };
    }
    return {
      ok: true,
      alreadyClosed: r.alreadyClosed ?? false,
      nextDate: r.nextDate,
      snapshotId: r.snapshotId ?? null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] closeBusinessDayPersist failed", {
      propertyId: input.propertyId,
      err: msg,
    });
    return { ok: false, error: "FO_DAY_CLOSE_PERSIST_FAILED" };
  }
}

/**
 * The room a line is "in" when a stay spans rooms (moved from a date): tonight's room, else the
 * next night ahead (not arrived yet), else the last night (departed).
 */
export function currentRoomForLine(
  assigns: readonly { stayDate: string; roomId: string }[],
  businessDate: string,
): string | null {
  if (assigns.length === 0) return null;
  const sorted = [...assigns].sort((a, b) => a.stayDate.localeCompare(b.stayDate));
  const tonight = sorted.find((a) => a.stayDate === businessDate);
  if (tonight) return tonight.roomId;
  const ahead = sorted.find((a) => a.stayDate > businessDate);
  return (ahead ?? sorted[sorted.length - 1]!).roomId;
}

const HOLD_TTL_MS = 3 * 60 * 1000;

export type RoomHoldRow = {
  id: string;
  propertyId: string;
  roomId: string;
  stayDate: string;
  staffId: string;
  holdToken: string;
  bookingLineId: string | null;
  expiresAt: string;
};

async function lockRoomNight(
  tx: (sqlText: string, params?: ReadonlyArray<unknown>) => Promise<unknown>,
  propertyId: string,
  roomId: string,
): Promise<boolean> {
  const rows = (await tx(
    `SELECT id FROM v2.rooms WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
    [roomId, propertyId],
  )) as { id: string }[];
  return rows.length > 0;
}

async function releaseExpiredHolds(
  tx: (sqlText: string, params?: ReadonlyArray<unknown>) => Promise<unknown>,
  propertyId: string,
  roomId: string,
  stayDates: string[],
): Promise<void> {
  await tx(
    `UPDATE v2.room_holds
        SET released_at = now()
      WHERE property_id = $1::uuid
        AND room_id = $2::uuid
        AND stay_date = ANY($3::date[])
        AND released_at IS NULL
        AND expires_at <= now()`,
    [propertyId, roomId, stayDates],
  );
}

export async function holdRoomPersist(input: {
  propertyId: string;
  roomId: string;
  stayDates: string[];
  staffId: string;
  holdToken: string;
  bookingLineId?: string | null;
  idempotencyKey: string;
}): Promise<{ ok: true; expiresAt: string } | { ok: false; error: string; code: string }> {
  if (input.stayDates.length === 0) {
    return { ok: false, error: "No nights to hold", code: "VALIDATION" };
  }
  try {
    return await withSqlTransaction(async (tx) => {
      const locked = await lockRoomNight(tx, input.propertyId, input.roomId);
      if (!locked) return { ok: false as const, error: "Room not found", code: "NOT_FOUND" };
      await releaseExpiredHolds(tx, input.propertyId, input.roomId, input.stayDates);

      const replay = await tx<{ expires_at: string }>(
        `SELECT expires_at::text
           FROM v2.room_holds
          WHERE property_id = $1::uuid AND idempotency_key = $2::uuid AND released_at IS NULL
          LIMIT 1`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) {
        return { ok: true as const, expiresAt: new Date(replay[0].expires_at).toISOString() };
      }

      for (const stayDate of input.stayDates) {
        const assigned = await tx<{ booking_line_id: string }>(
          `SELECT booking_line_id::text
             FROM v2.room_assignments
            WHERE property_id = $1::uuid AND room_id = $2::uuid AND stay_date = $3::date AND active
            FOR UPDATE`,
          [input.propertyId, input.roomId, stayDate],
        );
        if (assigned.some((a) => a.booking_line_id !== input.bookingLineId)) {
          return { ok: false as const, error: "Room was just taken", code: "CONFLICT" };
        }
        const held = await tx<{ hold_token: string }>(
          `SELECT hold_token::text
             FROM v2.room_holds
            WHERE property_id = $1::uuid AND room_id = $2::uuid AND stay_date = $3::date
              AND released_at IS NULL
            FOR UPDATE`,
          [input.propertyId, input.roomId, stayDate],
        );
        const other = held.find((h) => h.hold_token !== input.holdToken);
        if (other) {
          return { ok: false as const, error: "Room was just taken", code: "HELD" };
        }
      }

      const expiresAt = new Date(Date.now() + HOLD_TTL_MS).toISOString();
      for (const stayDate of input.stayDates) {
        const mine = await tx<{ id: string }>(
          `SELECT id::text
             FROM v2.room_holds
            WHERE property_id = $1::uuid AND room_id = $2::uuid AND stay_date = $3::date
              AND released_at IS NULL AND hold_token = $4::uuid
            FOR UPDATE`,
          [input.propertyId, input.roomId, stayDate, input.holdToken],
        );
        if (mine[0]) {
          await tx(
            `UPDATE v2.room_holds
                SET expires_at = $2::timestamptz, booking_line_id = $3::uuid, staff_id = $4
              WHERE id = $1::uuid`,
            [mine[0].id, expiresAt, input.bookingLineId ?? null, input.staffId],
          );
        } else {
          await tx(
            `INSERT INTO v2.room_holds
               (property_id, room_id, stay_date, staff_id, hold_token, booking_line_id, expires_at, idempotency_key)
             VALUES ($1::uuid, $2::uuid, $3::date, $4, $5::uuid, $6::uuid, $7::timestamptz, $8::uuid)`,
            [
              input.propertyId,
              input.roomId,
              stayDate,
              input.staffId,
              input.holdToken,
              input.bookingLineId ?? null,
              expiresAt,
              input.idempotencyKey,
            ],
          );
        }
      }
      return { ok: true as const, expiresAt };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] holdRoomPersist failed", { err: msg });
    if (/room_holds_one_open_night|duplicate key/i.test(msg)) {
      return { ok: false, error: "Room was just taken", code: "HELD" };
    }
    return { ok: false, error: "FO_HOLD_PERSIST_FAILED", code: "PERSIST" };
  }
}

export async function releaseRoomHoldPersist(input: {
  propertyId: string;
  staffId: string;
  holdToken: string;
}): Promise<{ ok: true; released: number } | { ok: false; error: string }> {
  try {
    const rows = await withSqlTransaction(async (tx) => {
      return tx<{ id: string }>(
        `UPDATE v2.room_holds
            SET released_at = now()
          WHERE property_id = $1::uuid
            AND staff_id = $2
            AND hold_token = $3::uuid
            AND released_at IS NULL
          RETURNING id::text`,
        [input.propertyId, input.staffId, input.holdToken],
      );
    });
    return { ok: true, released: rows.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] releaseRoomHoldPersist failed", { err: msg });
    return { ok: false, error: "FO_HOLD_RELEASE_FAILED" };
  }
}

export async function assignRoomsPersist(
  _db: Db,
  input: {
    propertyId: string;
    bookingLineId: string;
    roomId: string;
    stayDates: string[];
    assignmentIds: string[];
    /** Move from this night only — earlier nights keep their room. */
    fromDate?: string;
    staffId?: string;
    holdToken?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await withSqlTransaction(async (tx) => {
      const locked = await lockRoomNight(tx, input.propertyId, input.roomId);
      if (!locked) throw new Error("ROOM_NOT_FOUND");
      await releaseExpiredHolds(tx, input.propertyId, input.roomId, input.stayDates);

      for (const stayDate of input.stayDates) {
        const assigned = await tx<{ booking_line_id: string }>(
          `SELECT booking_line_id::text
             FROM v2.room_assignments
            WHERE property_id = $1::uuid AND room_id = $2::uuid AND stay_date = $3::date AND active
            FOR UPDATE`,
          [input.propertyId, input.roomId, stayDate],
        );
        if (assigned.some((a) => a.booking_line_id !== input.bookingLineId)) {
          throw new Error("ROOM_TAKEN");
        }
        const held = await tx<{ hold_token: string }>(
          `SELECT hold_token::text
             FROM v2.room_holds
            WHERE property_id = $1::uuid AND room_id = $2::uuid AND stay_date = $3::date
              AND released_at IS NULL AND expires_at > now()
            FOR UPDATE`,
          [input.propertyId, input.roomId, stayDate],
        );
        if (held.some((h) => h.hold_token !== (input.holdToken ?? ""))) {
          throw new Error("ROOM_HELD");
        }
      }

      await tx(
        `UPDATE v2.room_assignments
            SET active = false, version = version + 1
          WHERE property_id = $1::uuid
            AND booking_line_id = $2::uuid
            AND active
            AND ($3::date IS NULL OR stay_date >= $3::date)`,
        [input.propertyId, input.bookingLineId, input.fromDate ?? null],
      );
      for (let i = 0; i < input.stayDates.length; i++) {
        const stayDate = input.stayDates[i]!;
        const id = input.assignmentIds[i] ?? crypto.randomUUID();
        await tx(
          `INSERT INTO v2.room_assignments
             (id, property_id, booking_line_id, room_id, stay_date, active)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, true)`,
          [id, input.propertyId, input.bookingLineId, input.roomId, stayDate],
        );
      }
      await tx(
        `UPDATE v2.room_holds
            SET released_at = now()
          WHERE property_id = $1::uuid
            AND room_id = $2::uuid
            AND stay_date = ANY($3::date[])
            AND released_at IS NULL`,
        [input.propertyId, input.roomId, input.stayDates],
      );
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "ROOM_TAKEN" || msg === "ROOM_HELD" || /room_assignments_one_active_night|duplicate key/i.test(msg)) {
      return { ok: false, error: "Room was just taken" };
    }
    console.error("[fo-persist] assignRoomsPersist failed", { err: msg });
    return { ok: false, error: "FO_ASSIGN_PERSIST_FAILED" };
  }
}

/** Put a solo booking into an existing group of the same property (add a room to the party). */
export async function setBookingGroupPersist(
  db: Db,
  input: { propertyId: string; bookingId: string; groupId: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    return await db.transaction(async (tx) => {
      const [group] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(and(eq(groups.id, input.groupId), eq(groups.propertyId, input.propertyId)))
        .limit(1);
      if (!group) return { ok: false as const, error: "GROUP_NOT_FOUND" };
      const updated = await tx
        .update(bookings)
        .set({ groupId: input.groupId, version: sql`${bookings.version} + 1` })
        .where(and(eq(bookings.id, input.bookingId), eq(bookings.propertyId, input.propertyId)))
        .returning({ id: bookings.id });
      if (updated.length === 0) return { ok: false as const, error: "BOOKING_NOT_FOUND" };
      return { ok: true as const };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] setBookingGroupPersist failed", { err: msg });
    return { ok: false, error: "FO_GROUP_PERSIST_FAILED" };
  }
}

export async function changeBookingDatesPersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    checkOut: string;
    bookingLineId?: string;
    roomId?: string | null;
    addedNights?: string[];
    removedNights?: string[];
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(bookings)
        .set({
          checkOut: input.checkOut,
          version: sql`${bookings.version} + 1`,
        })
        .where(
          and(
            eq(bookings.id, input.bookingId),
            eq(bookings.propertyId, input.propertyId),
          ),
        );
      if (input.bookingLineId && input.removedNights?.length) {
        for (const stayDate of input.removedNights) {
          await tx
            .update(roomAssignments)
            .set({ active: false, version: sql`${roomAssignments.version} + 1` })
            .where(
              and(
                eq(roomAssignments.propertyId, input.propertyId),
                eq(roomAssignments.bookingLineId, input.bookingLineId),
                eq(roomAssignments.stayDate, stayDate),
                eq(roomAssignments.active, true),
              ),
            );
        }
      }
      if (input.bookingLineId && input.roomId && input.addedNights?.length) {
        for (const stayDate of input.addedNights) {
          await tx.insert(roomAssignments).values({
            id: crypto.randomUUID(),
            propertyId: input.propertyId,
            bookingLineId: input.bookingLineId,
            roomId: input.roomId,
            stayDate,
            active: true,
          });
        }
      }
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] changeBookingDatesPersist failed", { err: msg });
    return { ok: false, error: "FO_DATES_PERSIST_FAILED" };
  }
}

export async function blockRoomPersist(
  db: Db,
  input: {
    id: string;
    propertyId: string;
    roomId: string;
    blockKind: "ooo" | "oos" | "hold";
    fromDate: string;
    toDate: string;
    reason: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      await tx.insert(roomBlocks).values({
        id: input.id,
        propertyId: input.propertyId,
        roomId: input.roomId,
        blockKind: input.blockKind,
        fromDate: input.fromDate,
        toDate: input.toDate,
        reason: input.reason,
      });
      if (input.blockKind === "ooo") {
        await tx
          .update(rooms)
          .set({
            hkStatus: "ooo",
            version: sql`${rooms.version} + 1`,
          })
          .where(
            and(eq(rooms.id, input.roomId), eq(rooms.propertyId, input.propertyId)),
          );
      }
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] blockRoomPersist failed", { err: msg });
    return { ok: false, error: "FO_BLOCK_PERSIST_FAILED" };
  }
}

export async function releaseRoomBlockPersist(
  db: Db,
  input: { propertyId: string; blockId: string },
): Promise<{ ok: true; roomId: string | null } | { ok: false; error: string }> {
  try {
    return await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(roomBlocks)
        .where(
          and(
            eq(roomBlocks.id, input.blockId),
            eq(roomBlocks.propertyId, input.propertyId),
          ),
        )
        .limit(1);
      const row = existing[0];
      if (!row) return { ok: false as const, error: "BLOCK_NOT_FOUND" };
      if (row.releasedAt) return { ok: true as const, roomId: row.roomId };
      await tx
        .update(roomBlocks)
        .set({
          releasedAt: new Date(),
          version: sql`${roomBlocks.version} + 1`,
        })
        .where(eq(roomBlocks.id, input.blockId));
      if (row.blockKind === "ooo") {
        const stillOoo = await tx
          .select({ id: roomBlocks.id })
          .from(roomBlocks)
          .where(
            and(
              eq(roomBlocks.roomId, row.roomId),
              eq(roomBlocks.blockKind, "ooo"),
              sql`${roomBlocks.releasedAt} is null`,
            ),
          )
          .limit(1);
        if (stillOoo.length === 0) {
          await tx
            .update(rooms)
            .set({
              hkStatus: "dirty",
              version: sql`${rooms.version} + 1`,
            })
            .where(eq(rooms.id, row.roomId));
        }
      }
      return { ok: true as const, roomId: row.roomId };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] releaseRoomBlockPersist failed", { err: msg });
    return { ok: false, error: "FO_UNBLOCK_PERSIST_FAILED" };
  }
}

export async function voidLineWithReversalPersist(
  db: Db,
  input: {
    propertyId: string;
    folioId: string;
    reversalId: string;
    originalLineId: string;
    description: string;
    netAmount: number;
    scAmount: number;
    gstAmount: number;
    totalAmount: number;
    idempotencyKey: string;
    postedByStaffId?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      const original = await tx
        .select({ serviceDate: folioLines.serviceDate })
        .from(folioLines)
        .where(
          and(eq(folioLines.id, input.originalLineId), eq(folioLines.propertyId, input.propertyId)),
        )
        .for("update");
      await tx.insert(folioLines).values({
        id: input.reversalId,
        propertyId: input.propertyId,
        folioId: input.folioId,
        kind: "adjustment",
        description: input.description,
        netAmount: money(input.netAmount),
        scAmount: money(input.scAmount),
        gstAmount: money(input.gstAmount),
        totalAmount: money(input.totalAmount),
        idempotencyKey: input.idempotencyKey,
        serviceDate: original[0]?.serviceDate ?? null,
        postedByStaffId: input.postedByStaffId ?? null,
      });
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate/i.test(msg)) {
      if (await folioLineReplayMatches(db, input)) return { ok: true };
      console.error("[fo-persist] voidLineWithReversalPersist idempotency key collision", {
        folioId: input.folioId,
        originalLineId: input.originalLineId,
      });
      return { ok: false, error: "IDEMPOTENCY_KEY_CONFLICT" };
    }
    console.error("[fo-persist] voidLineWithReversalPersist failed", { err: msg });
    return { ok: false, error: "FO_VOID_PERSIST_FAILED" };
  }
}

export type RebillLegInput = {
  id: string;
  folioId: string;
  kind: string;
  description: string;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  totalAmount: number;
  idempotencyKey: string;
  serviceDate: string | null;
};

/**
 * Atomic per-night rebill: lock the booking's folios + line, append reversals for changed
 * nights, append the new night lines, and save the schedule — all or nothing.
 */
export async function rebillNightsPersist(
  db: Db,
  input: {
    propertyId: string;
    bookingId: string;
    bookingLineId: string;
    folioIds: string[];
    reversals: (RebillLegInput & { originalLineId: string })[];
    posts: RebillLegInput[];
    dailyPlans: FoDailyPlan[];
    mealPlan: string;
    /** When set, the booking moves to this check-out date (early departure). */
    checkOut?: string | null;
    postedByStaffId?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await db.transaction(async (tx) => {
      for (const folioId of [...input.folioIds].sort()) {
        const locked = await tx
          .select({ id: folios.id, status: folios.status })
          .from(folios)
          .where(and(eq(folios.id, folioId), eq(folios.propertyId, input.propertyId)))
          .for("update");
        if (locked[0]?.status !== "open") throw new Error("REBILL_FOLIO_NOT_OPEN");
      }
      const line = await tx
        .select({ id: bookingLines.id })
        .from(bookingLines)
        .where(
          and(
            eq(bookingLines.id, input.bookingLineId),
            eq(bookingLines.bookingId, input.bookingId),
            eq(bookingLines.propertyId, input.propertyId),
          ),
        )
        .for("update");
      if (line.length === 0) throw new Error("REBILL_LINE_NOT_FOUND");

      for (const r of input.reversals) {
        const original = await tx
          .select({ serviceDate: folioLines.serviceDate })
          .from(folioLines)
          .where(
            and(
              eq(folioLines.id, r.originalLineId),
              eq(folioLines.propertyId, input.propertyId),
              eq(folioLines.folioId, r.folioId),
            ),
          );
        if (original.length === 0) throw new Error("REBILL_ORIGINAL_NOT_FOUND");
        await tx.insert(folioLines).values({
          id: r.id,
          propertyId: input.propertyId,
          folioId: r.folioId,
          kind: "adjustment",
          description: r.description,
          netAmount: money(r.netAmount),
          scAmount: money(r.scAmount),
          gstAmount: money(r.gstAmount),
          totalAmount: money(r.totalAmount),
          idempotencyKey: r.idempotencyKey,
          serviceDate: original[0]?.serviceDate ?? r.serviceDate,
          postedByStaffId: input.postedByStaffId ?? null,
        });
      }
      for (const p of input.posts) {
        await tx.insert(folioLines).values({
          id: p.id,
          propertyId: input.propertyId,
          folioId: p.folioId,
          kind: p.kind,
          description: p.description,
          netAmount: money(p.netAmount),
          scAmount: money(p.scAmount),
          gstAmount: money(p.gstAmount),
          totalAmount: money(p.totalAmount),
          idempotencyKey: p.idempotencyKey,
          serviceDate: p.serviceDate,
          postedByStaffId: input.postedByStaffId ?? null,
        });
      }
      await tx
        .update(bookingLines)
        .set({
          dailyPlans: input.dailyPlans,
          mealPlan: input.mealPlan,
          version: sql`${bookingLines.version} + 1`,
        })
        .where(
          and(
            eq(bookingLines.id, input.bookingLineId),
            eq(bookingLines.propertyId, input.propertyId),
          ),
        );
      if (input.checkOut) {
        await tx
          .update(bookings)
          .set({ checkOut: input.checkOut, version: sql`${bookings.version} + 1` })
          .where(and(eq(bookings.id, input.bookingId), eq(bookings.propertyId, input.propertyId)));
        /* Nights from the new check-out on no longer hold the room. */
        await tx
          .update(roomAssignments)
          .set({ active: false, version: sql`${roomAssignments.version} + 1` })
          .where(
            and(
              eq(roomAssignments.propertyId, input.propertyId),
              eq(roomAssignments.bookingLineId, input.bookingLineId),
              eq(roomAssignments.active, true),
              sql`${roomAssignments.stayDate} >= ${input.checkOut}`,
            ),
          );
      }
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith("REBILL_")) return { ok: false, error: msg };
    if (/unique|duplicate/i.test(msg)) {
      console.error("[fo-persist] rebillNightsPersist idempotency collision", {
        bookingId: input.bookingId,
      });
      return { ok: false, error: "IDEMPOTENCY_KEY_CONFLICT" };
    }
    console.error("[fo-persist] rebillNightsPersist failed", { err: msg });
    return { ok: false, error: "FO_REBILL_PERSIST_FAILED" };
  }
}

export type UpdateRoomTypeError =
  | "ROOM_TYPE_NOT_IN_PROPERTY"
  | "ROOM_TYPE_CODE_TAKEN"
  | "FO_ROOM_TYPE_UPDATE_FAILED";

/**
 * Edit a room type by id so the code can be renamed without creating a second type.
 * Photos, rate cards and rooms stay linked by `room_types.id`.
 */
export async function updateRoomTypePersist(
  db: Db,
  input: {
    propertyId: string;
    roomTypeId: string;
    code: string;
    name: string;
    baseOccupancy: number;
  },
): Promise<
  | { ok: true; id: string; code: string; name: string; baseOccupancy: number }
  | { ok: false; error: UpdateRoomTypeError }
> {
  try {
    return await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from v2.room_types
        where id = ${input.roomTypeId}::uuid and property_id = ${input.propertyId}::uuid
        for update`);
      if (locked.length === 0) return { ok: false as const, error: "ROOM_TYPE_NOT_IN_PROPERTY" as const };
      const clash = await tx.execute(sql`
        select id from v2.room_types
        where property_id = ${input.propertyId}::uuid and code = ${input.code}
          and id <> ${input.roomTypeId}::uuid
        limit 1`);
      if (clash.length > 0) return { ok: false as const, error: "ROOM_TYPE_CODE_TAKEN" as const };
      await tx
        .update(roomTypes)
        .set({
          code: input.code,
          name: input.name,
          baseOccupancy: input.baseOccupancy,
          version: sql`${roomTypes.version} + 1`,
        })
        .where(and(eq(roomTypes.id, input.roomTypeId), eq(roomTypes.propertyId, input.propertyId)));
      return {
        ok: true as const,
        id: input.roomTypeId,
        code: input.code,
        name: input.name,
        baseOccupancy: input.baseOccupancy,
      };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/room_types.*code|duplicate key|23505/i.test(msg)) {
      return { ok: false, error: "ROOM_TYPE_CODE_TAKEN" };
    }
    console.error("[fo-persist] updateRoomTypePersist failed", { err: msg });
    return { ok: false, error: "FO_ROOM_TYPE_UPDATE_FAILED" };
  }
}

/** Dual-write room type so StayView inventory survives API restart. */
export async function upsertRoomTypePersist(
  db: Db,
  input: {
    propertyId: string;
    code: string;
    name: string;
    baseOccupancy: number;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    const rows = await db
      .insert(roomTypes)
      .values({
        propertyId: input.propertyId,
        code: input.code,
        name: input.name,
        baseOccupancy: input.baseOccupancy,
      })
      .onConflictDoUpdate({
        target: [roomTypes.propertyId, roomTypes.code],
        set: {
          name: input.name,
          baseOccupancy: input.baseOccupancy,
          version: sql`${roomTypes.version} + 1`,
        },
      })
      .returning({ id: roomTypes.id });
    const id = rows[0]?.id;
    if (!id) return { ok: false, error: "FO_ROOM_TYPE_PERSIST_FAILED" };
    return { ok: true, id };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] upsertRoomTypePersist failed", { err: msg });
    return { ok: false, error: "FO_ROOM_TYPE_PERSIST_FAILED" };
  }
}

/** Dual-write physical room so the rack is not wiped on Coolify redeploy. */
export async function createRoomPersist(
  db: Db,
  input: {
    propertyId: string;
    roomTypeId: string;
    number: string;
    floor: string | null;
    hkStatus?: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    await ensureProperty(db, input.propertyId);
    const owned = await db
      .select({ id: roomTypes.id })
      .from(roomTypes)
      .where(and(eq(roomTypes.id, input.roomTypeId), eq(roomTypes.propertyId, input.propertyId)))
      .limit(1);
    if (!owned[0]) return { ok: false, error: "ROOM_TYPE_NOT_IN_PROPERTY" };
    await db
      .insert(rooms)
      .values({
        propertyId: input.propertyId,
        roomTypeId: input.roomTypeId,
        number: input.number,
        floor: input.floor,
        hkStatus: input.hkStatus ?? "clean",
      })
      .onConflictDoNothing({ target: [rooms.propertyId, rooms.number] });
    const row = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.propertyId, input.propertyId), eq(rooms.number, input.number)))
      .limit(1);
    const id = row[0]?.id;
    if (!id) return { ok: false, error: "FO_ROOM_PERSIST_FAILED" };
    return { ok: true, id };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] createRoomPersist failed", { err: msg });
    return { ok: false, error: "FO_ROOM_PERSIST_FAILED" };
  }
}

/**
 * Rename a room, move it to another floor, or change its category.
 * Stays, assignments and folios reference `rooms.id`, so history follows the room.
 * Category change is refused while the room has an active night assignment.
 */
export async function updateRoomPersist(
  db: Db,
  input: {
    propertyId: string;
    roomId: string;
    number: string;
    floor: string | null;
    roomTypeId?: string;
  },
): Promise<
  | { ok: true; id: string; number: string; floor: string | null; roomTypeId: string }
  | {
      ok: false;
      error:
        | "ROOM_NOT_IN_PROPERTY"
        | "ROOM_NUMBER_TAKEN"
        | "ROOM_TYPE_NOT_IN_PROPERTY"
        | "ROOM_CATEGORY_ASSIGNED"
        | "FO_ROOM_UPDATE_FAILED";
    }
> {
  try {
    return await db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id, room_type_id from v2.rooms
        where id = ${input.roomId}::uuid and property_id = ${input.propertyId}::uuid
        for update`);
      if (locked.length === 0) return { ok: false as const, error: "ROOM_NOT_IN_PROPERTY" as const };
      const current = await tx
        .select({ roomTypeId: rooms.roomTypeId })
        .from(rooms)
        .where(and(eq(rooms.id, input.roomId), eq(rooms.propertyId, input.propertyId)))
        .limit(1);
      const currentTypeId = current[0]?.roomTypeId ?? "";
      if (!currentTypeId) return { ok: false as const, error: "FO_ROOM_UPDATE_FAILED" as const };
      const nextTypeId = input.roomTypeId ?? currentTypeId;
      if (input.roomTypeId && input.roomTypeId !== currentTypeId) {
        const typeOk = await tx.execute(sql`
          select id from v2.room_types
          where id = ${input.roomTypeId}::uuid and property_id = ${input.propertyId}::uuid
          limit 1`);
        if (typeOk.length === 0) return { ok: false as const, error: "ROOM_TYPE_NOT_IN_PROPERTY" as const };
        const assigned = await tx.execute(sql`
          select id from v2.room_assignments
          where property_id = ${input.propertyId}::uuid
            and room_id = ${input.roomId}::uuid
            and active
          limit 1`);
        if (assigned.length > 0) return { ok: false as const, error: "ROOM_CATEGORY_ASSIGNED" as const };
      }
      const clash = await tx.execute(sql`
        select id from v2.rooms
        where property_id = ${input.propertyId}::uuid and number = ${input.number}
          and id <> ${input.roomId}::uuid
        limit 1`);
      if (clash.length > 0) return { ok: false as const, error: "ROOM_NUMBER_TAKEN" as const };
      await tx
        .update(rooms)
        .set({
          number: input.number,
          floor: input.floor,
          roomTypeId: nextTypeId,
          version: sql`${rooms.version} + 1`,
        })
        .where(and(eq(rooms.id, input.roomId), eq(rooms.propertyId, input.propertyId)));
      return {
        ok: true as const,
        id: input.roomId,
        number: input.number,
        floor: input.floor,
        roomTypeId: nextTypeId,
      };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/rooms_property_number/.test(msg)) return { ok: false, error: "ROOM_NUMBER_TAKEN" };
    console.error("[fo-persist] updateRoomPersist failed", { err: msg });
    return { ok: false, error: "FO_ROOM_UPDATE_FAILED" };
  }
}

/** One stay night on `booking_lines.daily_plans` — room net only (meals post separately). */
export type FoDailyPlan = {
  date: string;
  mealPlan: "EP" | "CP" | "MAP" | "AP";
  nightlyNet: number;
  extraBed?: boolean;
  /** Set when this night is free of charge (FOC) — required reason, nightlyNet 0. */
  focReason?: string;
};

const DAILY_PLAN_MEALS = new Set(["EP", "CP", "MAP", "AP"]);

/** Validate stored jsonb; malformed rows return null so callers fall back to the line rate. */
export function parseDailyPlans(raw: unknown): FoDailyPlan[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: FoDailyPlan[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const r = item as Record<string, unknown>;
    if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
    if (typeof r.mealPlan !== "string" || !DAILY_PLAN_MEALS.has(r.mealPlan)) return null;
    if (typeof r.nightlyNet !== "number" || !Number.isFinite(r.nightlyNet) || r.nightlyNet < 0) {
      return null;
    }
    out.push({
      date: r.date,
      mealPlan: r.mealPlan as FoDailyPlan["mealPlan"],
      nightlyNet: r.nightlyNet,
      ...(r.extraBed === true ? { extraBed: true } : {}),
      ...(typeof r.focReason === "string" && r.focReason.trim()
        ? { focReason: r.focReason.trim() }
        : {}),
    });
  }
  return out;
}

export type FoHydrateSnapshot = {
  properties: {
    id: string;
    name: string;
    slug: string;
    scRate: number;
    gstRate: number;
    gstEnabled: boolean;
    currentBusinessDate: string;
  }[];
  roomTypes: {
    id: string;
    propertyId: string;
    code: string;
    name: string;
    baseOccupancy: number;
  }[];
  rooms: {
    id: string;
    propertyId: string;
    roomTypeId: string;
    number: string;
    floor: string | null;
    hkStatus: string;
  }[];
  guests: {
    id: string;
    propertyId: string;
    fullName: string;
    nationality: string | null;
    phone: string | null;
    email: string | null;
    vip: boolean;
    passportOrCid?: string | null;
  }[];
  groups: {
    id: string;
    propertyId: string;
    name: string;
    agentId: string | null;
  }[];
  bookings: {
    id: string;
    propertyId: string;
    confirmationNo: string;
    status: string;
    guestId: string | null;
    guestName: string;
    agentId: string | null;
    /** Resolved travel-agent display name for desk Agency bill. */
    agencyName: string | null;
    groupId: string | null;
    checkIn: string;
    checkOut: string;
    source: string;
    createdAt?: string | null;
    notes?: string | null;
    billingMode?: "standard" | "complementary" | "room_foc" | "no_bill";
    companionName?: string | null;
    companionPassportOrCid?: string | null;
    companionNationality?: string | null;
    adults?: number | null;
    children?: number | null;
    lines: {
      id: string;
      bookingId: string;
      roomTypeId: string;
      ratePlanId: string | null;
      netAmount: number | null;
      mealPlan: string;
      roomId: string | null;
      dailyPlans?: FoDailyPlan[];
    }[];
  }[];
  assignments: {
    id: string;
    propertyId: string;
    bookingLineId: string;
    bookingId: string;
    roomId: string;
    stayDate: string;
    active: boolean;
  }[];
  roomBlocks: {
    id: string;
    propertyId: string;
    roomId: string;
    blockKind: "ooo" | "oos" | "hold";
    fromDate: string;
    toDate: string;
    reason: string;
    releasedAt: string | null;
  }[];
  roomHolds: RoomHoldRow[];
  folios: {
    id: string;
    propertyId: string;
    bookingId: string;
    payerType: "guest" | "agent";
    status: string;
    balance: number;
  }[];
  folioLines: {
    id: string;
    folioId: string;
    propertyId: string;
    description: string;
    net: number;
    scAmount: number;
    gstAmount: number;
    totalAmount: number;
    sourceType: string;
    sourceId: string;
    postedAt: string;
    idempotencyKey: string;
  }[];
};

function num(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Load FO money/inventory rows from schema v2 into a plain snapshot for memory boot. */
export async function loadFrontOfficeSnapshot(
  db: Db,
): Promise<{ ok: true; data: FoHydrateSnapshot } | { ok: false; error: string }> {
  try {
    const propRows = await db.select().from(properties);
    const typeRows = await db.select().from(roomTypes);
    const roomRows = await db.select().from(rooms);
    const guestRows = await db.select().from(guests);
    const groupRows = await db.select().from(groups);
    const agentRows = await db.select().from(agents);
    const bookingRows = await db.select().from(bookings);
    const lineRows = await db.select().from(bookingLines);
    const assignRows = await db.select().from(roomAssignments);
    const blockRows = await db.select().from(roomBlocks);
    const holdRows = await db.select().from(roomHolds);
    const folioRows = await db.select().from(folios);
    const chargeRows = await db.select().from(folioLines);

    const guestNameById = new Map(guestRows.map((g) => [g.id, g.fullName]));
    const agentNameById = new Map(agentRows.map((a) => [a.id, a.name]));
    const bookingIdByLine = new Map(lineRows.map((l) => [l.id, l.bookingId]));

    const businessDateByProperty = new Map(
      propRows.map((p) => [p.id, String(p.currentBusinessDate)]),
    );
    const activeAssignsByLine = new Map<string, { stayDate: string; roomId: string }[]>();
    for (const a of assignRows) {
      if (!a.active) continue;
      const arr = activeAssignsByLine.get(a.bookingLineId) ?? [];
      arr.push({ stayDate: String(a.stayDate), roomId: a.roomId });
      activeAssignsByLine.set(a.bookingLineId, arr);
    }
    const activeRoomByLine = new Map<string, string>();
    for (const a of assignRows) {
      if (activeRoomByLine.has(a.bookingLineId)) continue;
      const roomId = currentRoomForLine(
        activeAssignsByLine.get(a.bookingLineId) ?? [],
        businessDateByProperty.get(a.propertyId) ?? "",
      );
      if (roomId) activeRoomByLine.set(a.bookingLineId, roomId);
    }

    const balanceByFolio = new Map<string, number>();
    for (const c of chargeRows) {
      const prev = balanceByFolio.get(c.folioId) ?? 0;
      balanceByFolio.set(c.folioId, Math.round((prev + num(c.totalAmount)) * 100) / 100);
    }

    const linesByBooking = new Map<string, FoHydrateSnapshot["bookings"][number]["lines"]>();
    for (const l of lineRows) {
      const arr = linesByBooking.get(l.bookingId) ?? [];
      arr.push({
        id: l.id,
        bookingId: l.bookingId,
        roomTypeId: l.roomTypeId,
        ratePlanId: l.ratePlanId,
        netAmount: l.netAmount != null ? num(l.netAmount) : null,
        mealPlan: l.mealPlan,
        roomId: activeRoomByLine.get(l.id) ?? null,
        ...(() => {
          const plans = parseDailyPlans(l.dailyPlans);
          return plans ? { dailyPlans: plans } : {};
        })(),
      });
      linesByBooking.set(l.bookingId, arr);
    }

    return {
      ok: true,
      data: {
        properties: propRows.map((p) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          scRate: num(p.scRate),
          gstRate: num(p.gstRate),
          gstEnabled: p.gstEnabled,
          currentBusinessDate: String(p.currentBusinessDate),
        })),
        roomTypes: typeRows.map((t) => ({
          id: t.id,
          propertyId: t.propertyId,
          code: t.code,
          name: t.name,
          baseOccupancy: t.baseOccupancy,
        })),
        rooms: roomRows.map((r) => ({
          id: r.id,
          propertyId: r.propertyId,
          roomTypeId: r.roomTypeId,
          number: r.number,
          floor: r.floor,
          hkStatus: r.hkStatus,
        })),
        guests: guestRows.map((g) => ({
          id: g.id,
          propertyId: g.propertyId,
          fullName: g.fullName,
          nationality: g.nationality,
          phone: g.phone,
          email: g.email,
          vip: g.vip,
          passportOrCid: g.passportOrCid,
        })),
        groups: groupRows.map((g) => ({
          id: g.id,
          propertyId: g.propertyId,
          name: g.name,
          agentId: g.agentId,
        })),
        bookings: bookingRows.map((b) => ({
          id: b.id,
          propertyId: b.propertyId,
          confirmationNo: b.confirmationNo,
          status: b.status,
          guestId: b.guestId,
          guestName: (b.guestId && guestNameById.get(b.guestId)) || "Guest",
          agentId: b.agentId ?? null,
          agencyName: (b.agentId && agentNameById.get(b.agentId)) || null,
          groupId: b.groupId,
          checkIn: String(b.checkIn),
          checkOut: String(b.checkOut),
          source: b.source,
          createdAt: isoCreatedAt(b.createdAt),
          notes: b.notes,
          billingMode: normalizeBillingMode(b.billingMode, b.notes),
          companionName: b.companionName,
          companionPassportOrCid: b.companionPassportOrCid,
          companionNationality: b.companionNationality,
          adults: b.adults ?? null,
          children: b.children ?? null,
          lines: linesByBooking.get(b.id) ?? [],
        })),
        assignments: assignRows.map((a) => ({
          id: a.id,
          propertyId: a.propertyId,
          bookingLineId: a.bookingLineId,
          bookingId: bookingIdByLine.get(a.bookingLineId) ?? "",
          roomId: a.roomId,
          stayDate: String(a.stayDate),
          active: a.active,
        })),
        roomBlocks: blockRows.map((b) => ({
          id: b.id,
          propertyId: b.propertyId,
          roomId: b.roomId,
          blockKind:
            b.blockKind === "oos" || b.blockKind === "hold" ? b.blockKind : "ooo",
          fromDate: String(b.fromDate),
          toDate: String(b.toDate),
          reason: b.reason,
          releasedAt: b.releasedAt ? new Date(b.releasedAt).toISOString() : null,
        })),
        roomHolds: holdRows
          .filter((h) => !h.releasedAt && new Date(h.expiresAt).getTime() > Date.now())
          .map((h) => ({
            id: h.id,
            propertyId: h.propertyId,
            roomId: h.roomId,
            stayDate: String(h.stayDate),
            staffId: h.staffId,
            holdToken: h.holdToken,
            bookingLineId: h.bookingLineId,
            expiresAt: new Date(h.expiresAt).toISOString(),
          })),
        folios: folioRows.map((f) => ({
          id: f.id,
          propertyId: f.propertyId,
          bookingId: f.bookingId,
          payerType: f.payerType === "agent" ? "agent" : "guest",
          status: f.status,
          balance: balanceByFolio.get(f.id) ?? 0,
        })),
        folioLines: chargeRows.map((c) => ({
          id: c.id,
          folioId: c.folioId,
          propertyId: c.propertyId,
          description: c.description,
          net: num(c.netAmount),
          scAmount: num(c.scAmount),
          gstAmount: num(c.gstAmount),
          totalAmount: num(c.totalAmount),
          sourceType: c.kind,
          sourceId: c.id,
          postedAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
          idempotencyKey: c.idempotencyKey,
        })),
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[fo-persist] loadFrontOfficeSnapshot failed", { err: msg });
    return { ok: false, error: "FO_HYDRATE_FAILED" };
  }
}

/**
 * Guest pre-registration: staff issues a capability token; guest fills
 * name / passport / nationality on /prereg/:token. Desk StayHub remains the editor.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { permission } from "@hos-v2/domain";
import { getDb, queryParams, withSqlTransaction } from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";
import {
  guestPreregOpenStatus,
  guestPreregPassportOk,
  isGuestPreregToken,
} from "./guest-prereg-token.js";

type PreregRow = {
  id: string;
  property_id: string;
  booking_id: string;
  token: string;
  expires_at: string;
  submitted_at: string | null;
  submitted_idempotency_key: string | null;
};

type MemPrereg = {
  id: string;
  propertyId: string;
  bookingId: string;
  token: string;
  expiresAt: string;
  submittedAt: string | null;
  submittedIdempotencyKey: string | null;
};

const memTokens = new Map<string, MemPrereg>();

const ROW_SQL = `id::text, property_id::text, booking_id::text, token,
  expires_at::text, submitted_at::text, submitted_idempotency_key::text`;

function newToken(): string {
  return randomBytes(24).toString("base64url");
}

function expiryForCheckout(checkOut: string): Date {
  const end = new Date(`${checkOut}T23:59:59+06:00`);
  if (Number.isNaN(end.getTime())) {
    return new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  }
  const min = Date.now() + 2 * 24 * 60 * 60 * 1000;
  return end.getTime() < min ? new Date(min) : end;
}

function publicGuestId(raw: string | null | undefined): string {
  const id = (raw ?? "").trim();
  if (!id || /^pending$/i.test(id) || /^PARTY:/i.test(id)) return "";
  return id;
}

async function loadDbToken(token: string): Promise<PreregRow | null> {
  const db = getDb();
  if (!db) return null;
  const rows = await queryParams<PreregRow>(
    `SELECT ${ROW_SQL} FROM v2.guest_prereg WHERE token = $1 LIMIT 1`,
    [token],
  );
  return rows[0] ?? null;
}

function loadMemToken(token: string): MemPrereg | null {
  return memTokens.get(token) ?? null;
}

export type GuestPreregPublic = {
  propertyName: string;
  confirmationNo: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  passportOrCid: string;
  nationality: string;
  companionName: string;
  companionPassportOrCid: string;
  companionNationality: string;
  submitted: boolean;
  expired: boolean;
  closed: boolean;
};

async function publicFromDb(token: string): Promise<
  | { ok: true; data: GuestPreregPublic }
  | { ok: false; error: string; code: string }
> {
  const row = await loadDbToken(token);
  if (!row) return { ok: false, error: "This pre-registration link is not valid", code: "NOT_FOUND" };
  const bookings = await queryParams<{
    confirmation_no: string;
    status: string;
    check_in: string;
    check_out: string;
    guest_id: string | null;
    companion_name: string | null;
    companion_passport_or_cid: string | null;
    companion_nationality: string | null;
    property_name: string;
    guest_name: string | null;
    passport_or_cid: string | null;
    nationality: string | null;
  }>(
    `SELECT b.confirmation_no, b.status, b.check_in::text, b.check_out::text,
            b.guest_id::text, b.companion_name, b.companion_passport_or_cid, b.companion_nationality,
            p.name AS property_name,
            g.full_name AS guest_name, g.passport_or_cid, g.nationality
       FROM v2.bookings b
       JOIN v2.properties p ON p.id = b.property_id
       LEFT JOIN v2.guests g ON g.id = b.guest_id AND g.property_id = b.property_id
      WHERE b.id = $1::uuid AND b.property_id = $2::uuid
      LIMIT 1`,
    [row.booking_id, row.property_id],
  );
  const booking = bookings[0];
  if (!booking) return { ok: false, error: "Stay not found for this link", code: "NOT_FOUND" };
  const expired = new Date(row.expires_at).getTime() < Date.now();
  const closed = !guestPreregOpenStatus(booking.status);
  return {
    ok: true,
    data: {
      propertyName: booking.property_name,
      confirmationNo: booking.confirmation_no,
      checkIn: booking.check_in.slice(0, 10),
      checkOut: booking.check_out.slice(0, 10),
      guestName: booking.guest_name ?? "",
      passportOrCid: publicGuestId(booking.passport_or_cid),
      nationality: booking.nationality ?? "",
      companionName: booking.companion_name ?? "",
      companionPassportOrCid: publicGuestId(booking.companion_passport_or_cid),
      companionNationality: booking.companion_nationality ?? "",
      submitted: Boolean(row.submitted_at),
      expired,
      closed,
    },
  };
}

function publicFromMemory(token: string):
  | { ok: true; data: GuestPreregPublic }
  | { ok: false; error: string; code: string } {
  const row = loadMemToken(token);
  if (!row) return { ok: false, error: "This pre-registration link is not valid", code: "NOT_FOUND" };
  const booking = store.bookings.find(
    (b) => b.id === row.bookingId && b.propertyId === row.propertyId,
  );
  if (!booking) return { ok: false, error: "Stay not found for this link", code: "NOT_FOUND" };
  const guest = booking.guestId
    ? store.guests.find((g) => g.id === booking.guestId && g.propertyId === row.propertyId)
    : undefined;
  const property = store.properties.get(row.propertyId);
  const expired = new Date(row.expiresAt).getTime() < Date.now();
  return {
    ok: true,
    data: {
      propertyName: property?.name ?? "Hotel",
      confirmationNo: booking.confirmationNo,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      guestName: guest?.fullName || booking.guestName,
      passportOrCid: publicGuestId(guest?.passportOrCid),
      nationality: guest?.nationality ?? "",
      companionName: booking.companionName ?? "",
      companionPassportOrCid: publicGuestId(booking.companionPassportOrCid),
      companionNationality: booking.companionNationality ?? "",
      submitted: Boolean(row.submittedAt),
      expired,
      closed: !guestPreregOpenStatus(booking.status),
    },
  };
}

export async function guestPreregOpen(token: string) {
  if (!isGuestPreregToken(token)) {
    return { ok: false as const, error: "This pre-registration link is not valid", code: "NOT_FOUND" };
  }
  try {
    if (getDb()) return await publicFromDb(token);
    return publicFromMemory(token);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[guestPreregOpen]", { err: msg });
    return { ok: false as const, error: "Could not open pre-registration", code: "PERSIST" };
  }
}

const submitSchema = z.object({
  guestName: z.string().trim().min(1).max(160),
  passportOrCid: z.string().trim().min(4).max(64),
  nationality: z.string().trim().max(80).optional(),
  companionName: z.string().trim().max(160).optional(),
  companionPassportOrCid: z.string().trim().max(64).optional(),
  companionNationality: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().uuid(),
});

export async function guestPreregSubmit(token: string, raw: unknown) {
  if (!isGuestPreregToken(token)) {
    return { ok: false as const, error: "This pre-registration link is not valid", code: "NOT_FOUND" };
  }
  const parsed = submitSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false as const, error: "Check name and passport / CID", code: "VALIDATION" };
  }
  const input = parsed.data;
  if (!guestPreregPassportOk(input.passportOrCid)) {
    return {
      ok: false as const,
      error: "Passport / CID must be at least 4 characters",
      code: "VALIDATION",
    };
  }
  const companionName = input.companionName?.trim() || "";
  const companionId = input.companionPassportOrCid?.trim() || "";
  if (companionName && companionId && !guestPreregPassportOk(companionId)) {
    return {
      ok: false as const,
      error: "Companion passport / CID must be at least 4 characters",
      code: "VALIDATION",
    };
  }

  const db = getDb();
  if (db) {
    try {
      const result = await withSqlTransaction(async (tx) => {
        const tokens = await tx<PreregRow>(
          `SELECT ${ROW_SQL} FROM v2.guest_prereg WHERE token = $1 FOR UPDATE`,
          [token],
        );
        const row = tokens[0];
        if (!row) {
          return { ok: false as const, error: "This pre-registration link is not valid", code: "NOT_FOUND" };
        }
        if (new Date(row.expires_at).getTime() < Date.now()) {
          return { ok: false as const, error: "This pre-registration link has expired", code: "EXPIRED" };
        }
        if (row.submitted_idempotency_key === input.idempotencyKey) {
          return { ok: true as const, data: { idempotent: true } };
        }
        const bookings = await tx<{
          id: string;
          property_id: string;
          status: string;
          guest_id: string | null;
        }>(
          `SELECT id::text, property_id::text, status, guest_id::text
             FROM v2.bookings
            WHERE id = $1::uuid AND property_id = $2::uuid
            FOR UPDATE`,
          [row.booking_id, row.property_id],
        );
        const booking = bookings[0];
        if (!booking) {
          return { ok: false as const, error: "Stay not found for this link", code: "NOT_FOUND" };
        }
        if (!guestPreregOpenStatus(booking.status)) {
          return { ok: false as const, error: "This stay is closed for pre-registration", code: "CONFLICT" };
        }
        const guestId = booking.guest_id ?? randomUUID();
        if (booking.guest_id) {
          const guests = await tx<{ id: string }>(
            `SELECT id::text FROM v2.guests WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
            [booking.guest_id, row.property_id],
          );
          if (!guests[0]) {
            return { ok: false as const, error: "Guest profile missing", code: "NOT_FOUND" };
          }
          await tx(
            `UPDATE v2.guests
                SET full_name = $3, passport_or_cid = $4, nationality = $5, version = version + 1
              WHERE id = $1::uuid AND property_id = $2::uuid`,
            [
              booking.guest_id,
              row.property_id,
              input.guestName,
              input.passportOrCid,
              input.nationality?.trim() || null,
            ],
          );
        } else {
          await tx(
            `INSERT INTO v2.guests (id, property_id, full_name, nationality, passport_or_cid, vip, version)
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, false, 1)`,
            [
              guestId,
              row.property_id,
              input.guestName,
              input.nationality?.trim() || null,
              input.passportOrCid,
            ],
          );
        }
        await tx(
          `UPDATE v2.bookings
              SET guest_id = $3::uuid,
                  companion_name = $4,
                  companion_passport_or_cid = $5,
                  companion_nationality = $6,
                  version = version + 1
            WHERE id = $1::uuid AND property_id = $2::uuid`,
          [
            booking.id,
            row.property_id,
            guestId,
            companionName || null,
            companionName ? companionId || null : null,
            companionName ? input.companionNationality?.trim() || null : null,
          ],
        );
        await tx(
          `UPDATE v2.guest_prereg
              SET submitted_at = now(), submitted_idempotency_key = $2::uuid
            WHERE id = $1::uuid`,
          [row.id, input.idempotencyKey],
        );
        return { ok: true as const, data: { idempotent: false, guestId, bookingId: booking.id } };
      });
      if (result.ok && result.data && "guestId" in result.data) {
        const savedGuestId = result.data.guestId;
        const savedBookingId = result.data.bookingId;
        if (!savedGuestId || !savedBookingId) {
          return { ok: false as const, error: "Could not save pre-registration", code: "PERSIST" };
        }
        const booking = store.bookings.find((b) => b.id === savedBookingId);
        if (booking) {
          booking.guestId = savedGuestId;
          booking.guestName = input.guestName;
          booking.companionName = companionName || null;
          booking.companionPassportOrCid = companionName ? companionId || null : null;
          booking.companionNationality = companionName
            ? input.companionNationality?.trim() || null
            : null;
          let guest = store.guests.find((g) => g.id === savedGuestId);
          if (guest) {
            guest.fullName = input.guestName;
            guest.passportOrCid = input.passportOrCid;
            guest.nationality = input.nationality?.trim() || null;
          } else {
            store.guests.push({
              id: savedGuestId,
              propertyId: booking.propertyId,
              fullName: input.guestName,
              nationality: input.nationality?.trim() || null,
              phone: null,
              email: null,
              vip: false,
              passportOrCid: input.passportOrCid,
            });
          }
        }
      }
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[guestPreregSubmit]", { err: msg });
      return { ok: false as const, error: "Could not save pre-registration", code: "PERSIST" };
    }
  }

  const row = loadMemToken(token);
  if (!row) return { ok: false as const, error: "This pre-registration link is not valid", code: "NOT_FOUND" };
  if (new Date(row.expiresAt).getTime() < Date.now()) {
    return { ok: false as const, error: "This pre-registration link has expired", code: "EXPIRED" };
  }
  if (row.submittedIdempotencyKey === input.idempotencyKey) {
    return { ok: true as const, data: { idempotent: true } };
  }
  const booking = store.bookings.find(
    (b) => b.id === row.bookingId && b.propertyId === row.propertyId,
  );
  if (!booking) return { ok: false as const, error: "Stay not found for this link", code: "NOT_FOUND" };
  if (!guestPreregOpenStatus(booking.status)) {
    return { ok: false as const, error: "This stay is closed for pre-registration", code: "CONFLICT" };
  }
  let guest = booking.guestId
    ? store.guests.find((g) => g.id === booking.guestId && g.propertyId === row.propertyId)
    : undefined;
  if (guest) {
    guest.fullName = input.guestName;
    guest.passportOrCid = input.passportOrCid;
    guest.nationality = input.nationality?.trim() || null;
  } else {
    guest = {
      id: randomUUID(),
      propertyId: row.propertyId,
      fullName: input.guestName,
      nationality: input.nationality?.trim() || null,
      phone: null,
      email: null,
      vip: false,
      passportOrCid: input.passportOrCid,
    };
    store.guests.push(guest);
  }
  booking.guestId = guest.id;
  booking.guestName = input.guestName;
  booking.companionName = companionName || null;
  booking.companionPassportOrCid = companionName ? companionId || null : null;
  booking.companionNationality = companionName
    ? input.companionNationality?.trim() || null
    : null;
  row.submittedAt = new Date().toISOString();
  row.submittedIdempotencyKey = input.idempotencyKey;
  return { ok: true as const, data: { idempotent: false, guestId: guest.id, bookingId: booking.id } };
}

registerCommand("guestPrereg.issue", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("guests", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find(
    (b) => b.id === input.bookingId && b.propertyId === input.propertyId,
  );
  let checkOut = booking?.checkOut ?? "";
  let status = booking?.status ?? "";
  const db = getDb();
  if (db) {
    const rows = await queryParams<{ check_out: string; status: string }>(
      `SELECT check_out::text, status FROM v2.bookings
        WHERE id = $1::uuid AND property_id = $2::uuid LIMIT 1`,
      [input.bookingId, input.propertyId],
    );
    if (!rows[0]) return { ok: false, error: "Stay not found", code: "NOT_FOUND" };
    checkOut = rows[0].check_out.slice(0, 10);
    status = rows[0].status;
  } else if (!booking) {
    return { ok: false, error: "Stay not found", code: "NOT_FOUND" };
  }
  if (!guestPreregOpenStatus(status)) {
    return { ok: false, error: "This stay is closed for pre-registration", code: "CONFLICT" };
  }

  const expiresAt = expiryForCheckout(checkOut);
  if (db) {
    const existing = await queryParams<PreregRow>(
      `SELECT ${ROW_SQL} FROM v2.guest_prereg
        WHERE booking_id = $1::uuid AND property_id = $2::uuid LIMIT 1`,
      [input.bookingId, input.propertyId],
    );
    if (existing[0] && new Date(existing[0].expires_at).getTime() >= Date.now()) {
      return {
        ok: true,
        data: {
          token: existing[0].token,
          expiresAt: existing[0].expires_at,
          submitted: Boolean(existing[0].submitted_at),
        },
      };
    }
    const token = newToken();
    if (existing[0]) {
      await queryParams(
        `UPDATE v2.guest_prereg
            SET token = $3, expires_at = $4::timestamptz, submitted_at = NULL,
                submitted_idempotency_key = NULL, created_by = $5
          WHERE booking_id = $1::uuid AND property_id = $2::uuid`,
        [input.bookingId, input.propertyId, token, expiresAt.toISOString(), ctx.actor.staffId],
      );
    } else {
      await queryParams(
        `INSERT INTO v2.guest_prereg
           (property_id, booking_id, token, expires_at, created_by)
         VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz, $5)`,
        [input.propertyId, input.bookingId, token, expiresAt.toISOString(), ctx.actor.staffId],
      );
    }
    ctx.audit({
      action: "guestPrereg.issue",
      entityType: "booking",
      entityId: input.bookingId,
      after: { expiresAt: expiresAt.toISOString() },
    });
    return { ok: true, data: { token, expiresAt: expiresAt.toISOString(), submitted: false } };
  }

  for (const row of memTokens.values()) {
    if (row.bookingId === input.bookingId && row.propertyId === input.propertyId) {
      if (new Date(row.expiresAt).getTime() >= Date.now()) {
        return {
          ok: true,
          data: { token: row.token, expiresAt: row.expiresAt, submitted: Boolean(row.submittedAt) },
        };
      }
      memTokens.delete(row.token);
    }
  }
  const token = newToken();
  memTokens.set(token, {
    id: randomUUID(),
    propertyId: input.propertyId,
    bookingId: input.bookingId,
    token,
    expiresAt: expiresAt.toISOString(),
    submittedAt: null,
    submittedIdempotencyKey: null,
  });
  return { ok: true, data: { token, expiresAt: expiresAt.toISOString(), submitted: false } };
});

registerCommand("guestPrereg.status", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      bookingIds: z.array(z.string().uuid()).max(80),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("guests", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.bookingIds.length === 0) {
    return { ok: true, data: { rows: [] } };
  }
  const db = getDb();
  if (db) {
    const rows = await queryParams<{
      booking_id: string;
      token: string;
      expires_at: string;
      submitted_at: string | null;
    }>(
      `SELECT booking_id::text, token, expires_at::text, submitted_at::text
         FROM v2.guest_prereg
        WHERE property_id = $1::uuid AND booking_id = ANY($2::uuid[])`,
      [input.propertyId, input.bookingIds],
    );
    return {
      ok: true,
      data: {
        rows: rows.map((r) => ({
          bookingId: r.booking_id,
          token: r.token,
          expiresAt: r.expires_at,
          submitted: Boolean(r.submitted_at),
          expired: new Date(r.expires_at).getTime() < Date.now(),
        })),
      },
    };
  }
  const rows = [...memTokens.values()]
    .filter((r) => r.propertyId === input.propertyId && input.bookingIds.includes(r.bookingId))
    .map((r) => ({
      bookingId: r.bookingId,
      token: r.token,
      expiresAt: r.expiresAt,
      submitted: Boolean(r.submittedAt),
      expired: new Date(r.expiresAt).getTime() < Date.now(),
    }));
  return { ok: true, data: { rows } };
});

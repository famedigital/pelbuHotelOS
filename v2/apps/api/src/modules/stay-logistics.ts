/**
 * Stay logistics — guide / driver / vehicle, arrival & departure, diet, agency, pax, VIP, phone.
 * FO and reservations capture once in StayHub; Print Studio and every department sheet read it
 * back through the enriched booking (`/v1/reservations`, `/v1/desk/day`, `/v1/stays/:id`).
 *
 *   command stay.updateLogistics   patch one booking or a whole group (≤ 60 bookings) atomically
 */
import { getDb, queryParams, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { normalizeClockTime, normalizeDietTags, permission } from "@hos-v2/domain";
import { z } from "zod";
import { assertPermission, assertProperty, idempotencyKeySchema } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

export type StayLogisticsDto = {
  guideRegistryId: string | null;
  guideName: string | null;
  guidePhone: string | null;
  guideLicense: string | null;
  driverRegistryId: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehicleRegistryId: string | null;
  vehiclePlate: string | null;
  arrivalTime: string | null;
  arrivalFlight: string | null;
  pickupPoint: string | null;
  departureTime: string | null;
  departureFlight: string | null;
  dietTags: string[];
  allergyNote: string | null;
  agentId: string | null;
  agencyName: string | null;
  version: number;
  updatedBy: string | null;
  updatedAt: string | null;
};

type LogisticsRow = {
  booking_id: string;
  guide_registry_id: string | null;
  guide_name: string | null;
  guide_phone: string | null;
  guide_license: string | null;
  driver_registry_id: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  vehicle_registry_id: string | null;
  vehicle_plate: string | null;
  arrival_time: string | null;
  arrival_flight: string | null;
  pickup_point: string | null;
  departure_time: string | null;
  departure_flight: string | null;
  diet_tags: string[] | null;
  allergy_note: string | null;
  agent_id: string | null;
  agency_name: string | null;
  version: number;
  last_idempotency_key: string | null;
  updated_by: string;
  updated_at: string;
};

const SELECT_COLS = `booking_id::text, guide_registry_id::text, guide_name, guide_phone, guide_license,
  driver_registry_id::text, driver_name, driver_phone, vehicle_registry_id::text, vehicle_plate,
  arrival_time, arrival_flight, pickup_point, departure_time, departure_flight, diet_tags, allergy_note,
  agent_id::text, agency_name, version, last_idempotency_key::text, updated_by, updated_at::text`;

export function emptyLogistics(): StayLogisticsDto {
  return {
    guideRegistryId: null,
    guideName: null,
    guidePhone: null,
    guideLicense: null,
    driverRegistryId: null,
    driverName: null,
    driverPhone: null,
    vehicleRegistryId: null,
    vehiclePlate: null,
    arrivalTime: null,
    arrivalFlight: null,
    pickupPoint: null,
    departureTime: null,
    departureFlight: null,
    dietTags: [],
    allergyNote: null,
    agentId: null,
    agencyName: null,
    version: 0,
    updatedBy: null,
    updatedAt: null,
  };
}

function rowToDto(r: LogisticsRow): StayLogisticsDto {
  return {
    guideRegistryId: r.guide_registry_id,
    guideName: r.guide_name,
    guidePhone: r.guide_phone,
    guideLicense: r.guide_license,
    driverRegistryId: r.driver_registry_id,
    driverName: r.driver_name,
    driverPhone: r.driver_phone,
    vehicleRegistryId: r.vehicle_registry_id,
    vehiclePlate: r.vehicle_plate,
    arrivalTime: r.arrival_time,
    arrivalFlight: r.arrival_flight,
    pickupPoint: r.pickup_point,
    departureTime: r.departure_time,
    departureFlight: r.departure_flight,
    dietTags: normalizeDietTags(r.diet_tags ?? []),
    allergyNote: r.allergy_note,
    agentId: r.agent_id,
    agencyName: r.agency_name,
    version: Number(r.version) || 1,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
  };
}

/** propertyId → bookingId → logistics. Writes go through `stay.updateLogistics` only, so the cache stays in step. */
const cache = new Map<string, Map<string, StayLogisticsDto>>();
const loading = new Map<string, Promise<void>>();

function propertyCache(propertyId: string): Map<string, StayLogisticsDto> {
  let m = cache.get(propertyId);
  if (!m) {
    m = new Map();
    cache.set(propertyId, m);
  }
  return m;
}

/** Load a property's logistics once per process. A failed load is retried on the next read. */
export async function ensureLogisticsLoaded(propertyId: string): Promise<void> {
  if (cache.has(propertyId)) return;
  if (!getDb()) {
    cache.set(propertyId, new Map());
    return;
  }
  const inflight = loading.get(propertyId);
  if (inflight) return inflight;
  const p = (async () => {
    try {
      const rows = await queryParams<LogisticsRow>(
        `SELECT ${SELECT_COLS} FROM v2.booking_logistics WHERE property_id = $1::uuid`,
        [propertyId],
      );
      const m = new Map<string, StayLogisticsDto>();
      for (const r of rows) m.set(r.booking_id, rowToDto(r));
      cache.set(propertyId, m);
    } finally {
      loading.delete(propertyId);
    }
  })();
  loading.set(propertyId, p);
  return p;
}

export function logisticsFor(propertyId: string, bookingId: string): StayLogisticsDto | null {
  return cache.get(propertyId)?.get(bookingId) ?? null;
}

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
const clock = z
  .string()
  .trim()
  .max(8)
  .nullable()
  .optional()
  .refine((v) => v == null || v === "" || normalizeClockTime(v) !== "", "Time must be HH:MM");

export const logisticsPatchSchema = z
  .object({
    guideRegistryId: z.string().uuid().nullable().optional(),
    guideName: nullableText(120),
    guidePhone: nullableText(40),
    guideLicense: nullableText(60),
    driverRegistryId: z.string().uuid().nullable().optional(),
    driverName: nullableText(120),
    driverPhone: nullableText(40),
    vehicleRegistryId: z.string().uuid().nullable().optional(),
    vehiclePlate: nullableText(30),
    arrivalTime: clock,
    arrivalFlight: nullableText(30),
    pickupPoint: nullableText(120),
    departureTime: clock,
    departureFlight: nullableText(30),
    dietTags: z.array(z.string().max(40)).max(20).optional(),
    allergyNote: nullableText(300),
    agentId: z.string().uuid().nullable().optional(),
    agencyName: nullableText(160),
  })
  .strict();
export type LogisticsPatch = z.infer<typeof logisticsPatchSchema>;

const updateSchema = z
  .object({
    propertyId: z.string().uuid(),
    bookingIds: z.array(z.string().uuid()).min(1).max(60),
    logistics: logisticsPatchSchema.optional(),
    adults: z.number().int().min(0).max(20).nullable().optional(),
    children: z.number().int().min(0).max(20).nullable().optional(),
    guestPhone: z.string().trim().max(40).nullable().optional(),
    vip: z.boolean().optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

function clean(v: string | null | undefined): string | null {
  const t = v?.trim() ?? "";
  return t ? t : null;
}

/** Field-level merge: `undefined` keeps the stored value, `null` / "" clears it. Pure — unit tested. */
export function mergeLogistics(prev: StayLogisticsDto, patch: LogisticsPatch): StayLogisticsDto {
  const next: StayLogisticsDto = { ...prev };
  const textKeys = [
    "guideName",
    "guidePhone",
    "guideLicense",
    "driverName",
    "driverPhone",
    "vehiclePlate",
    "arrivalFlight",
    "pickupPoint",
    "departureFlight",
    "allergyNote",
    "agencyName",
  ] as const;
  for (const k of textKeys) {
    if (patch[k] !== undefined) next[k] = clean(patch[k]);
  }
  const idKeys = ["guideRegistryId", "driverRegistryId", "vehicleRegistryId", "agentId"] as const;
  for (const k of idKeys) {
    if (patch[k] !== undefined) next[k] = patch[k] ?? null;
  }
  if (patch.arrivalTime !== undefined) next.arrivalTime = normalizeClockTime(patch.arrivalTime) || null;
  if (patch.departureTime !== undefined) next.departureTime = normalizeClockTime(patch.departureTime) || null;
  if (patch.dietTags !== undefined) next.dietTags = normalizeDietTags(patch.dietTags);
  return next;
}

async function assertRegistryKinds(tx: TxQueryFn, patch: LogisticsPatch): Promise<string | null> {
  const wanted: Array<[string, "guide" | "driver" | "vehicle"]> = [];
  if (patch.guideRegistryId) wanted.push([patch.guideRegistryId, "guide"]);
  if (patch.driverRegistryId) wanted.push([patch.driverRegistryId, "driver"]);
  if (patch.vehicleRegistryId) wanted.push([patch.vehicleRegistryId, "vehicle"]);
  if (wanted.length === 0) return null;
  const rows = await tx<{ id: string; kind: string }>(
    `SELECT id::text, kind FROM v2.registry_profiles WHERE id = ANY($1::uuid[])`,
    [wanted.map(([id]) => id)],
  );
  for (const [id, kind] of wanted) {
    const hit = rows.find((r) => r.id === id);
    if (!hit) return `Registry profile not found (${kind})`;
    if (hit.kind !== kind) return `Registry profile is a ${hit.kind}, not a ${kind}`;
  }
  return null;
}

class LogisticsError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

registerCommand("stay.updateLogistics", async (raw, ctx) => {
  const input = updateSchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("stayview", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const bookingIds = [...new Set(input.bookingIds)];
  const bookings = bookingIds.map((id) =>
    store.bookings.find((b) => b.id === id && b.propertyId === input.propertyId),
  );
  if (bookings.some((b) => !b)) {
    return { ok: false, error: "Booking not found for this property", code: "NOT_FOUND" };
  }
  const patch = input.logistics;
  const touchesGuest = input.guestPhone !== undefined || input.vip !== undefined;
  const touchesPax = input.adults !== undefined || input.children !== undefined;
  if (!patch && !touchesGuest && !touchesPax) {
    return { ok: false, error: "Nothing to update", code: "VALIDATION" };
  }

  await ensureLogisticsLoaded(input.propertyId);
  const pc = propertyCache(input.propertyId);
  const actor = ctx.actor.staffId;
  const results = new Map<string, StayLogisticsDto>();

  if (getDb()) {
    try {
      await withSqlTransaction(async (tx) => {
        const locked = await tx<{ id: string }>(
          `SELECT id::text FROM v2.bookings
           WHERE id = ANY($1::uuid[]) AND property_id = $2::uuid
           ORDER BY id FOR UPDATE`,
          [bookingIds, input.propertyId],
        );
        if (locked.length !== bookingIds.length) {
          throw new LogisticsError("Booking not found for this property", "NOT_FOUND");
        }
        if (patch) {
          const regErr = await assertRegistryKinds(tx, patch);
          if (regErr) throw new LogisticsError(regErr, "VALIDATION");
          if (patch.agentId) {
            const agent = await tx<{ id: string }>(
              `SELECT id::text FROM v2.agents WHERE id = $1::uuid AND property_id = $2::uuid`,
              [patch.agentId, input.propertyId],
            );
            if (agent.length === 0) throw new LogisticsError("Agent not found for this property", "VALIDATION");
          }
          for (const bookingId of bookingIds) {
            const existing = await tx<LogisticsRow>(
              `SELECT ${SELECT_COLS} FROM v2.booking_logistics WHERE booking_id = $1::uuid FOR UPDATE`,
              [bookingId],
            );
            const prevRow = existing[0];
            if (prevRow?.last_idempotency_key === input.idempotencyKey) {
              results.set(bookingId, rowToDto(prevRow));
              continue;
            }
            const next = mergeLogistics(prevRow ? rowToDto(prevRow) : emptyLogistics(), patch);
            const saved = await tx<LogisticsRow>(
              `INSERT INTO v2.booking_logistics (
                 booking_id, property_id, guide_registry_id, guide_name, guide_phone, guide_license,
                 driver_registry_id, driver_name, driver_phone, vehicle_registry_id, vehicle_plate,
                 arrival_time, arrival_flight, pickup_point, departure_time, departure_flight,
                 diet_tags, allergy_note, agent_id, agency_name, version, last_idempotency_key, updated_by, updated_at)
               VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, $8, $9, $10::uuid, $11,
                       $12, $13, $14, $15, $16, $17::text[], $18, $19::uuid, $20, 1, $21::uuid, $22, now())
               ON CONFLICT (booking_id) DO UPDATE SET
                 guide_registry_id = EXCLUDED.guide_registry_id, guide_name = EXCLUDED.guide_name,
                 guide_phone = EXCLUDED.guide_phone, guide_license = EXCLUDED.guide_license,
                 driver_registry_id = EXCLUDED.driver_registry_id, driver_name = EXCLUDED.driver_name,
                 driver_phone = EXCLUDED.driver_phone, vehicle_registry_id = EXCLUDED.vehicle_registry_id,
                 vehicle_plate = EXCLUDED.vehicle_plate, arrival_time = EXCLUDED.arrival_time,
                 arrival_flight = EXCLUDED.arrival_flight, pickup_point = EXCLUDED.pickup_point,
                 departure_time = EXCLUDED.departure_time, departure_flight = EXCLUDED.departure_flight,
                 diet_tags = EXCLUDED.diet_tags, allergy_note = EXCLUDED.allergy_note,
                 agent_id = EXCLUDED.agent_id, agency_name = EXCLUDED.agency_name,
                 version = v2.booking_logistics.version + 1,
                 last_idempotency_key = EXCLUDED.last_idempotency_key,
                 updated_by = EXCLUDED.updated_by, updated_at = now()
               WHERE v2.booking_logistics.property_id = EXCLUDED.property_id
               RETURNING ${SELECT_COLS}`,
              [
                bookingId,
                input.propertyId,
                next.guideRegistryId,
                next.guideName,
                next.guidePhone,
                next.guideLicense,
                next.driverRegistryId,
                next.driverName,
                next.driverPhone,
                next.vehicleRegistryId,
                next.vehiclePlate,
                next.arrivalTime,
                next.arrivalFlight,
                next.pickupPoint,
                next.departureTime,
                next.departureFlight,
                next.dietTags,
                next.allergyNote,
                next.agentId,
                next.agencyName,
                input.idempotencyKey,
                actor,
              ],
            );
            if (!saved[0]) throw new LogisticsError("Logistics row belongs to another property", "FORBIDDEN");
            results.set(bookingId, rowToDto(saved[0]));
          }
        }
        if (touchesPax) {
          await tx(
            `UPDATE v2.bookings SET
               adults = CASE WHEN $3::boolean THEN $4::int ELSE adults END,
               children = CASE WHEN $5::boolean THEN $6::int ELSE children END
             WHERE id = ANY($1::uuid[]) AND property_id = $2::uuid`,
            [
              bookingIds,
              input.propertyId,
              input.adults !== undefined,
              input.adults ?? null,
              input.children !== undefined,
              input.children ?? null,
            ],
          );
        }
        if (touchesGuest) {
          await tx(
            `UPDATE v2.guests g SET
               phone = CASE WHEN $3::boolean THEN $4 ELSE g.phone END,
               vip = CASE WHEN $5::boolean THEN $6::boolean ELSE g.vip END
             FROM v2.bookings b
             WHERE b.guest_id = g.id AND b.id = ANY($1::uuid[]) AND b.property_id = $2::uuid
               AND g.property_id = $2::uuid`,
            [
              bookingIds,
              input.propertyId,
              input.guestPhone !== undefined,
              clean(input.guestPhone),
              input.vip !== undefined,
              input.vip ?? false,
            ],
          );
        }
      });
    } catch (err) {
      if (err instanceof LogisticsError) return { ok: false, error: err.message, code: err.code };
      throw err;
    }
  } else if (patch) {
    const now = new Date().toISOString();
    for (const bookingId of bookingIds) {
      const prev = pc.get(bookingId) ?? emptyLogistics();
      results.set(bookingId, { ...mergeLogistics(prev, patch), version: prev.version + 1, updatedBy: actor, updatedAt: now });
    }
  }

  for (const [bookingId, dto] of results) pc.set(bookingId, dto);
  for (const b of bookings) {
    if (!b) continue;
    if (input.adults !== undefined) b.adults = input.adults;
    if (input.children !== undefined) b.children = input.children;
    if (touchesGuest && b.guestId) {
      const g = store.guests.find((x) => x.id === b.guestId && x.propertyId === input.propertyId);
      if (g) {
        if (input.guestPhone !== undefined) g.phone = clean(input.guestPhone);
        if (input.vip !== undefined) g.vip = input.vip;
      }
    }
  }

  ctx.audit({
    action: "stay.updateLogistics",
    entityType: "booking",
    entityId: bookingIds[0],
    after: {
      bookingIds,
      logistics: patch ?? null,
      adults: input.adults,
      children: input.children,
      guestPhone: input.guestPhone !== undefined ? "set" : undefined,
      vip: input.vip,
    },
  });
  return {
    ok: true,
    data: {
      bookingIds,
      logistics: Object.fromEntries(bookingIds.map((id) => [id, pc.get(id) ?? emptyLogistics()])),
    },
  };
});

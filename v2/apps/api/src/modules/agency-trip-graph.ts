/**
 * M06–M10 — stays, staff, budget, docs, share links
 */
import { createHash, randomBytes } from "node:crypto";
import {
  agencyOrgIdFromActor,
  buildFieldPackHtml,
  buildGuestLetterHtml,
  buildHotelVoucherHtml,
  buildItineraryHtml,
  buildOpsPackHtml,
  buildReceiptPackHtml,
  canPlaceInnoraHold,
  permission,
  projectShareTier,
  tripMargin,
  validateDualStayCreate,
  type AgencyTripRecord,
  type BudgetLine,
  type BudgetLineKind,
  type DocPack,
  type ShareTier,
} from "@hos-v2/domain";
import {
  createReservationPersist,
  getDb,
  queryRaw,
  requireDb,
} from "@hos-v2/db";
import { z } from "zod";
import { assertPermission, idempotencyKeySchema } from "../platform/command.js";
import { registerCommand } from "./registry.js";

function sqlUuid(id: string): string | null {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return null;
  return parsed.data.replace(/'/g, "''");
}

function sqlText(value: string): string {
  return value.replace(/'/g, "''");
}

function requireOrg(actor: Parameters<typeof agencyOrgIdFromActor>[0]) {
  try {
    return { ok: true as const, orgId: agencyOrgIdFromActor(actor) };
  } catch {
    return {
      ok: false as const,
      error: {
        ok: false as const,
        error: "No agency organisation on session",
        code: "NO_AGENCY_ORG",
      },
    };
  }
}

function mintShareToken(): { token: string; tokenHash: string } {
  const token = randomBytes(24).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  return { token, tokenHash };
}

function hashShareToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function assertTripOwned(tripId: string, orgId: string) {
  const safeTrip = sqlUuid(tripId);
  const safeOrg = sqlUuid(orgId);
  if (!safeTrip || !safeOrg) return null;
  const rows = (await queryRaw(
    `SELECT id::text AS id, code, client_name, pax_adults, pax_children,
            dietary_notes, arrival_flight,
            start_date::text AS start_date, end_date::text AS end_date,
            client_gross_sell_chh, sdf_total_chh
     FROM v2.agency_trips
     WHERE id = '${safeTrip}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     LIMIT 1`,
  )) as {
    id: string;
    code: string;
    client_name: string;
    pax_adults: number;
    pax_children: number;
    dietary_notes: string | null;
    arrival_flight: string | null;
    start_date: string;
    end_date: string;
    client_gross_sell_chh: string | number | null;
    sdf_total_chh: string | number | null;
  }[];
  return rows[0] ?? null;
}

async function loadAgencyTripRecord(tripId: string, orgId: string): Promise<AgencyTripRecord | null> {
  const trip = await assertTripOwned(tripId, orgId);
  if (!trip) return null;
  const safeTrip = sqlUuid(tripId)!;

  const days = (await queryRaw(
    `SELECT day_index, date::text AS date, title, narrative, overnight_dzongkhag
     FROM v2.agency_trip_days WHERE trip_id = '${safeTrip}'::uuid ORDER BY day_index`,
  )) as {
    day_index: number;
    date: string;
    title: string;
    narrative: string;
    overnight_dzongkhag: string | null;
  }[];

  const stays = (await queryRaw(
    `SELECT id::text AS id, property_id::text AS property_id, property_name, room_type_name,
            check_in::text AS check_in, check_out::text AS check_out, meal_plan, nightly_net_chh,
            source, hold_status, confirmation_no, dzongkhag, rooms_count
     FROM v2.agency_trip_stays WHERE trip_id = '${safeTrip}'::uuid ORDER BY check_in`,
  )) as {
    id: string;
    property_id: string | null;
    property_name: string;
    room_type_name: string;
    check_in: string;
    check_out: string;
    meal_plan: string;
    nightly_net_chh: string | number | null;
    source: string;
    hold_status: string;
    confirmation_no: string | null;
    dzongkhag: string | null;
    rooms_count: number;
  }[];

  const staffRows = (await queryRaw(
    `SELECT
       g.full_name AS guide_name, g.phone AS guide_phone,
       d.full_name AS driver_name, d.phone AS driver_phone,
       v.plate AS vehicle_plate
     FROM v2.agency_trip_staff s
     LEFT JOIN v2.agency_guides g ON g.id = s.guide_id
     LEFT JOIN v2.agency_drivers d ON d.id = s.driver_id
     LEFT JOIN v2.agency_vehicles v ON v.id = s.vehicle_id
     WHERE s.trip_id = '${safeTrip}'::uuid
     LIMIT 1`,
  )) as {
    guide_name: string | null;
    guide_phone: string | null;
    driver_name: string | null;
    driver_phone: string | null;
    vehicle_plate: string | null;
  }[];

  const budget = (await queryRaw(
    `SELECT id::text AS id, kind, label, qty, unit_chh, amount_chh, is_client_visible
     FROM v2.agency_trip_budget_lines WHERE trip_id = '${safeTrip}'::uuid ORDER BY sort_order, created_at`,
  )) as {
    id: string;
    kind: string;
    label: string;
    qty: number;
    unit_chh: string | number;
    amount_chh: string | number;
    is_client_visible: boolean;
  }[];

  const staff = staffRows[0];
  return {
    id: trip.id,
    code: trip.code,
    clientName: trip.client_name,
    paxAdults: Number(trip.pax_adults),
    paxChildren: Number(trip.pax_children),
    dietaryNotes: trip.dietary_notes,
    arrivalFlight: trip.arrival_flight,
    days: days.map((d) => ({
      dayIndex: Number(d.day_index),
      date: d.date,
      title: d.title,
      narrative: d.narrative,
      overnightDzongkhag: d.overnight_dzongkhag,
    })),
    stays: stays.map((s) => ({
      id: s.id,
      propertyId: s.property_id,
      propertyName: s.property_name,
      roomTypeName: s.room_type_name,
      roomNumbers: [],
      checkIn: s.check_in,
      checkOut: s.check_out,
      mealPlan: s.meal_plan,
      nightlyNetRateChh:
        s.nightly_net_chh == null ? null : Number(s.nightly_net_chh),
      source: s.source,
      holdStatus: s.hold_status,
      confirmationNo: s.confirmation_no,
      dzongkhag: s.dzongkhag,
      roomsCount: Number(s.rooms_count),
    })),
    staff: {
      guideName: staff?.guide_name ?? null,
      guidePhone: staff?.guide_phone ?? null,
      driverName: staff?.driver_name ?? null,
      driverPhone: staff?.driver_phone ?? null,
      vehiclePlate: staff?.vehicle_plate ?? null,
    },
    budgetLines: budget.map(
      (b): BudgetLine => ({
        id: b.id,
        kind: b.kind as BudgetLineKind,
        label: b.label,
        qty: Number(b.qty),
        unitChh: Number(b.unit_chh),
        amountChh: Number(b.amount_chh),
        isClientVisible: Boolean(b.is_client_visible),
      }),
    ),
    clientGrossSellChh:
      trip.client_gross_sell_chh == null ? null : Number(trip.client_gross_sell_chh),
    sdfTotalChh: trip.sdf_total_chh == null ? null : Number(trip.sdf_total_chh),
    passportDocUrls: [],
  };
}

/* ─── M06 stays ─── */

registerCommand("agency.trip.stay.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "stays.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ tripId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid tripId", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const rows = (await queryRaw(
    `SELECT id::text AS id, property_id::text AS property_id, property_name, room_type_name,
            check_in::text AS check_in, check_out::text AS check_out, meal_plan, rooms_count,
            nightly_net_chh, booking_id::text AS booking_id, hold_status, confirmation_no,
            source, catalog_hotel_id::text AS catalog_hotel_id, dzongkhag
     FROM v2.agency_trip_stays WHERE trip_id = '${safeTrip}'::uuid ORDER BY check_in`,
  )) as Record<string, unknown>[];
  return {
    ok: true,
    data: {
      stays: rows.map((r) => ({
        id: String(r.id),
        propertyId: r.property_id ? String(r.property_id) : null,
        propertyName: String(r.property_name),
        roomTypeName: String(r.room_type_name),
        checkIn: String(r.check_in),
        checkOut: String(r.check_out),
        mealPlan: String(r.meal_plan),
        roomsCount: Number(r.rooms_count),
        nightlyNetChh: r.nightly_net_chh == null ? null : Number(r.nightly_net_chh),
        bookingId: r.booking_id ? String(r.booking_id) : null,
        holdStatus: String(r.hold_status),
        confirmationNo: r.confirmation_no ? String(r.confirmation_no) : null,
        source: String(r.source ?? "innora"),
        catalogHotelId: r.catalog_hotel_id ? String(r.catalog_hotel_id) : null,
        dzongkhag: r.dzongkhag ? String(r.dzongkhag) : null,
        hasLiveInventory: String(r.source ?? "innora") === "innora" && Boolean(r.property_id),
      })),
    },
  };
});

registerCommand("agency.trip.stay.create", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "stays.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      source: z.enum(["innora", "catalog", "manual"]).optional(),
      propertyId: z.string().uuid().optional().nullable(),
      catalogHotelId: z.string().uuid().optional().nullable(),
      propertyName: z.string().trim().min(1).max(200).optional(),
      dzongkhag: z.string().trim().max(120).optional().nullable(),
      checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      mealPlan: z.enum(["EP", "CP", "MAP", "AP"]).optional(),
      roomsCount: z.number().int().min(1).max(40).optional(),
      roomTypeName: z.string().trim().max(120).optional(),
      nightlyNetChh: z.number().int().optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid stay payload", code: "VALIDATION" };

  const trip = await assertTripOwned(parsed.data.tripId, org.orgId);
  if (!trip) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };

  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const d = parsed.data;
  const source = d.source ?? (d.propertyId ? "innora" : d.catalogHotelId ? "catalog" : "manual");

  let propertyName = d.propertyName?.trim() ?? "";
  let agentId: string | null = null;
  let propertyId: string | null = d.propertyId ?? null;
  let catalogHotelId: string | null = d.catalogHotelId ?? null;
  let dzongkhag = d.dzongkhag ?? null;

  if (source === "innora") {
    if (!propertyId) {
      return { ok: false, error: "Innora stays require propertyId", code: "INNORA_REQUIRES_PROPERTY" };
    }
    const safeProp = sqlUuid(propertyId)!;
    const links = (await queryRaw(
      `SELECT agent_id::text AS agent_id, p.name AS property_name
       FROM v2.agency_org_hotel_links l
       JOIN v2.properties p ON p.id = l.property_id
       WHERE l.agency_org_id = '${safeOrg}'::uuid
         AND l.property_id = '${safeProp}'::uuid
         AND l.status = 'active'
       LIMIT 1`,
    )) as { agent_id: string; property_name: string }[];
    const link = links[0];
    if (!link) {
      return { ok: false, error: "Property not linked to this agency", code: "NO_HOTEL_LINK" };
    }
    agentId = link.agent_id;
    propertyName = propertyName || link.property_name;
  } else if (source === "catalog") {
    if (!catalogHotelId) {
      return { ok: false, error: "Catalog stays require catalogHotelId", code: "CATALOG_REQUIRES_HOTEL" };
    }
    const safeCat = sqlUuid(catalogHotelId)!;
    const hotels = (await queryRaw(
      `SELECT name, dzongkhag, innora_property_id::text AS innora_property_id
       FROM v2.agency_catalog_hotels WHERE id = '${safeCat}'::uuid AND active = true LIMIT 1`,
    )) as { name: string; dzongkhag: string; innora_property_id: string | null }[];
    const hotel = hotels[0];
    if (!hotel) return { ok: false, error: "Catalog hotel not found", code: "NOT_FOUND" };
    propertyName = propertyName || hotel.name;
    dzongkhag = dzongkhag || hotel.dzongkhag;
    // If catalog row is matched to a linked Innora property, upgrade to innora source
    if (hotel.innora_property_id) {
      const links = (await queryRaw(
        `SELECT agent_id::text AS agent_id, p.name AS property_name
         FROM v2.agency_org_hotel_links l
         JOIN v2.properties p ON p.id = l.property_id
         WHERE l.agency_org_id = '${safeOrg}'::uuid
           AND l.property_id = '${sqlUuid(hotel.innora_property_id)}'::uuid
           AND l.status = 'active'
         LIMIT 1`,
      )) as { agent_id: string; property_name: string }[];
      if (links[0]) {
        propertyId = hotel.innora_property_id;
        agentId = links[0].agent_id;
        propertyName = links[0].property_name;
      }
    }
  } else if (!propertyName) {
    return { ok: false, error: "Manual stays require propertyName", code: "VALIDATION" };
  }

  const effectiveSource =
    source === "catalog" && propertyId && agentId ? "innora" : source;

  const validated = validateDualStayCreate({
    source: effectiveSource,
    propertyId,
    catalogHotelId,
    propertyName,
    dzongkhag,
    checkIn: d.checkIn,
    checkOut: d.checkOut,
  });
  if (!validated.ok) {
    return { ok: false, error: validated.error, code: validated.code };
  }

  const meal = d.mealPlan ?? "MAP";
  const rooms = d.roomsCount ?? 1;
  const typeName = sqlText(d.roomTypeName ?? "TBD");
  const net = d.nightlyNetChh == null ? "NULL" : String(d.nightlyNetChh);
  const propSql = validated.propertyId
    ? `'${sqlUuid(validated.propertyId)}'::uuid`
    : "NULL";
  const agentSql = agentId ? `'${sqlUuid(agentId)}'::uuid` : "NULL";
  const catSql = validated.catalogHotelId
    ? `'${sqlUuid(validated.catalogHotelId)}'::uuid`
    : "NULL";
  const dzSql = validated.dzongkhag
    ? `'${sqlText(validated.dzongkhag)}'`
    : "NULL";

  const rows = (await queryRaw(
    `INSERT INTO v2.agency_trip_stays (
       trip_id, agency_org_id, property_id, agent_id, room_type_name, property_name,
       check_in, check_out, meal_plan, rooms_count, nightly_net_chh, hold_status,
       source, catalog_hotel_id, dzongkhag
     ) VALUES (
       '${safeTrip}'::uuid, '${safeOrg}'::uuid, ${propSql}, ${agentSql},
       '${typeName}', '${sqlText(validated.propertyName)}',
       '${d.checkIn}'::date, '${d.checkOut}'::date, '${meal}', ${rooms}, ${net},
       '${validated.holdStatus}', '${validated.source}', ${catSql}, ${dzSql}
     )
     RETURNING id::text AS id, hold_status, source`,
  )) as { id: string; hold_status: string; source: string }[];
  const stay = rows[0];
  if (!stay) return { ok: false, error: "Stay insert failed", code: "DB" };
  ctx.audit({ action: "agency.trip.stay.create", entityType: "agency_trip_stay", entityId: stay.id });
  return {
    ok: true,
    data: {
      stayId: stay.id,
      holdStatus: stay.hold_status,
      source: stay.source,
      hasLiveInventory: canPlaceInnoraHold(
        stay.source as "innora" | "catalog" | "manual",
        validated.propertyId,
      ),
    },
  };
});

registerCommand("agency.trip.stay.placeHold", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "stays.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      stayId: z.string().uuid(),
      roomTypeId: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid hold payload", code: "VALIDATION" };

  const safeOrg = sqlUuid(org.orgId)!;
  const safeStay = sqlUuid(parsed.data.stayId)!;
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const db = getDb();
  if (!db) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const stays = (await queryRaw(
    `SELECT s.id::text AS id, s.trip_id::text AS trip_id, s.property_id::text AS property_id,
            s.agent_id::text AS agent_id, s.check_in::text AS check_in, s.check_out::text AS check_out,
            s.meal_plan, s.rooms_count, s.hold_status, s.booking_id::text AS booking_id,
            s.nightly_net_chh, s.source, t.client_name, t.code AS trip_code, o.name AS org_name
     FROM v2.agency_trip_stays s
     JOIN v2.agency_trips t ON t.id = s.trip_id
     JOIN v2.agency_orgs o ON o.id = s.agency_org_id
     WHERE s.id = '${safeStay}'::uuid AND s.agency_org_id = '${safeOrg}'::uuid
     LIMIT 1`,
  )) as {
    id: string;
    trip_id: string;
    property_id: string | null;
    agent_id: string | null;
    check_in: string;
    check_out: string;
    meal_plan: string;
    rooms_count: number;
    hold_status: string;
    booking_id: string | null;
    nightly_net_chh: string | number | null;
    source: string;
    client_name: string;
    trip_code: string;
    org_name: string;
  }[];
  const stay = stays[0];
  if (!stay) return { ok: false, error: "Stay not found", code: "NOT_FOUND" };
  if (
    !canPlaceInnoraHold(
      stay.source as "innora" | "catalog" | "manual",
      stay.property_id,
    )
  ) {
    return {
      ok: false,
      error: "Off-network stays have no live inventory — cannot place Innora hold",
      code: "NO_LIVE_INVENTORY",
    };
  }
  if (stay.booking_id || stay.hold_status === "held") {
    return {
      ok: true,
      data: {
        stayId: stay.id,
        bookingId: stay.booking_id,
        holdStatus: stay.hold_status,
        idempotent: true,
      },
    };
  }
  if (!stay.agent_id) {
    return { ok: false, error: "Stay missing MoU agent_id", code: "NO_AGENT" };
  }

  if (!stay.property_id) {
    return { ok: false, error: "Stay missing Innora property_id", code: "NO_LIVE_INVENTORY" };
  }

  let roomTypeId = parsed.data.roomTypeId ?? null;
  if (!roomTypeId) {
    const types = (await queryRaw(
      `SELECT id::text AS id FROM v2.room_types
       WHERE property_id = '${sqlUuid(stay.property_id)}'::uuid
       ORDER BY code ASC LIMIT 1`,
    )) as { id: string }[];
    roomTypeId = types[0]?.id ?? null;
  }
  if (!roomTypeId) {
    return { ok: false, error: "No room type on property — pass roomTypeId", code: "NO_ROOM_TYPE" };
  }

  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const folioId = crypto.randomUUID();
  const agencyFolioId = crypto.randomUUID();
  const guestId = crypto.randomUUID();
  const confirmationNo = `${stay.trip_code}-${stay.id.slice(0, 8).toUpperCase()}`;

  const persisted = await createReservationPersist(db, {
    propertyId: stay.property_id,
    bookingId,
    lineId,
    folioId,
    agencyFolioId,
    guestId,
    guestName: stay.client_name,
    confirmationNo,
    status: "held",
    checkIn: stay.check_in,
    checkOut: stay.check_out,
    roomTypeId,
    ratePlanId: null,
    mealPlan: stay.meal_plan,
    source: "agent_portal",
    groupId: null,
    netAmount: null,
  });
  if (!persisted.ok) {
    await queryRaw(
      `UPDATE v2.agency_trip_stays SET hold_status = 'failed', updated_at = now()
       WHERE id = '${safeStay}'::uuid`,
    );
    return { ok: false, error: persisted.error, code: "HOLD_FAILED" };
  }

  await queryRaw(
    `UPDATE v2.bookings SET agent_id = '${sqlUuid(stay.agent_id)}'::uuid
     WHERE id = '${sqlUuid(bookingId)}'::uuid AND property_id = '${sqlUuid(stay.property_id)}'::uuid`,
  );
  await queryRaw(
    `UPDATE v2.agency_trip_stays
     SET booking_id = '${sqlUuid(bookingId)}'::uuid,
         hold_status = 'held',
         confirmation_no = '${sqlText(confirmationNo)}',
         room_type_id = '${sqlUuid(roomTypeId)}'::uuid,
         updated_at = now()
     WHERE id = '${safeStay}'::uuid`,
  );

  ctx.audit({
    action: "agency.trip.stay.placeHold",
    entityType: "agency_trip_stay",
    entityId: stay.id,
  });
  return {
    ok: true,
    data: {
      stayId: stay.id,
      bookingId,
      confirmationNo,
      holdStatus: "held",
      agencyName: stay.org_name,
    },
  };
});

/* ─── M07 staff ─── */

registerCommand("agency.trip.staff.get", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "staff.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ tripId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid tripId", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const rows = (await queryRaw(
    `SELECT id::text AS id, guide_id::text AS guide_id, driver_id::text AS driver_id,
            vehicle_id::text AS vehicle_id, notes
     FROM v2.agency_trip_staff WHERE trip_id = '${safeTrip}'::uuid LIMIT 1`,
  )) as Record<string, unknown>[];
  const r = rows[0];
  return {
    ok: true,
    data: {
      staff: r
        ? {
            id: String(r.id),
            guideId: r.guide_id ? String(r.guide_id) : null,
            driverId: r.driver_id ? String(r.driver_id) : null,
            vehicleId: r.vehicle_id ? String(r.vehicle_id) : null,
            notes: r.notes ? String(r.notes) : null,
          }
        : null,
    },
  };
});

registerCommand("agency.trip.staff.assign", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "staff.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      guideId: z.string().uuid().optional().nullable(),
      driverId: z.string().uuid().optional().nullable(),
      vehicleId: z.string().uuid().optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid staff payload", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const guideSql = parsed.data.guideId ? `'${sqlUuid(parsed.data.guideId)}'::uuid` : "NULL";
  const driverSql = parsed.data.driverId ? `'${sqlUuid(parsed.data.driverId)}'::uuid` : "NULL";
  const vehicleSql = parsed.data.vehicleId ? `'${sqlUuid(parsed.data.vehicleId)}'::uuid` : "NULL";
  const notesSql = parsed.data.notes ? `'${sqlText(parsed.data.notes)}'` : "NULL";

  const rows = (await queryRaw(
    `INSERT INTO v2.agency_trip_staff (
       trip_id, agency_org_id, guide_id, driver_id, vehicle_id, notes
     ) VALUES (
       '${safeTrip}'::uuid, '${safeOrg}'::uuid, ${guideSql}, ${driverSql}, ${vehicleSql}, ${notesSql}
     )
     ON CONFLICT (trip_id) DO UPDATE SET
       guide_id = EXCLUDED.guide_id,
       driver_id = EXCLUDED.driver_id,
       vehicle_id = EXCLUDED.vehicle_id,
       notes = EXCLUDED.notes,
       updated_at = now()
     RETURNING id::text AS id`,
  )) as { id: string }[];
  return { ok: true, data: { staffId: rows[0]?.id } };
});

/* ─── M08 budget ─── */

registerCommand("agency.trip.budget.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "budget.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ tripId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid tripId", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const record = await loadAgencyTripRecord(parsed.data.tripId, org.orgId);
  if (!record) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  const margin = tripMargin({
    lines: record.budgetLines,
    sellChh: record.clientGrossSellChh ?? undefined,
  });
  return { ok: true, data: { lines: record.budgetLines, margin } };
});

registerCommand("agency.trip.budget.upsertLine", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "budget.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      id: z.string().uuid().optional(),
      kind: z.enum(["sdf", "hotel", "guide", "vehicle", "entry", "misc", "sell"]),
      label: z.string().trim().min(1).max(200),
      qty: z.number().int().min(0).max(10000),
      unitChh: z.number().int(),
      isClientVisible: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid budget line", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const amount = parsed.data.qty * parsed.data.unitChh;
  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const d = parsed.data;

  if (d.id) {
    const safeId = sqlUuid(d.id)!;
    const rows = (await queryRaw(
      `UPDATE v2.agency_trip_budget_lines
       SET kind = '${d.kind}', label = '${sqlText(d.label)}', qty = ${d.qty},
           unit_chh = ${d.unitChh}, amount_chh = ${amount},
           is_client_visible = ${d.isClientVisible === true}, updated_at = now()
       WHERE id = '${safeId}'::uuid AND trip_id = '${safeTrip}'::uuid AND agency_org_id = '${safeOrg}'::uuid
       RETURNING id::text AS id`,
    )) as { id: string }[];
    if (!rows[0]) return { ok: false, error: "Line not found", code: "NOT_FOUND" };
    return { ok: true, data: { lineId: rows[0].id, amountChh: amount } };
  }

  const rows = (await queryRaw(
    `INSERT INTO v2.agency_trip_budget_lines (
       trip_id, agency_org_id, kind, label, qty, unit_chh, amount_chh, is_client_visible
     ) VALUES (
       '${safeTrip}'::uuid, '${safeOrg}'::uuid, '${d.kind}', '${sqlText(d.label)}',
       ${d.qty}, ${d.unitChh}, ${amount}, ${d.isClientVisible === true}
     ) RETURNING id::text AS id`,
  )) as { id: string }[];
  return { ok: true, data: { lineId: rows[0]?.id, amountChh: amount } };
});

registerCommand("agency.trip.budget.setSell", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "budget.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      clientGrossSellChh: z.number().int().min(0),
      sdfTotalChh: z.number().int().min(0).optional().nullable(),
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid sell payload", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const sdf =
    parsed.data.sdfTotalChh == null ? "NULL" : String(parsed.data.sdfTotalChh);
  await queryRaw(
    `UPDATE v2.agency_trips
     SET client_gross_sell_chh = ${parsed.data.clientGrossSellChh},
         sdf_total_chh = ${sdf},
         updated_at = now(), version = version + 1
     WHERE id = '${safeTrip}'::uuid AND agency_org_id = '${safeOrg}'::uuid`,
  );
  return { ok: true, data: { clientGrossSellChh: parsed.data.clientGrossSellChh } };
});

/* ─── M09 docs ─── */

registerCommand("agency.trip.doc.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "docs.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ tripId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid tripId", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const rows = (await queryRaw(
    `SELECT id::text AS id, doc_kind, title, status, created_at::text AS created_at
     FROM v2.agency_trip_documents WHERE trip_id = '${safeTrip}'::uuid
     ORDER BY created_at DESC`,
  )) as Record<string, unknown>[];
  return {
    ok: true,
    data: {
      documents: rows.map((r) => ({
        id: String(r.id),
        docKind: String(r.doc_kind),
        title: String(r.title),
        status: String(r.status),
        createdAt: String(r.created_at),
      })),
    },
  };
});

registerCommand("agency.trip.doc.generateItinerary", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "docs.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      pack: z
        .enum(["guest", "voucher", "ops", "field", "receipt", "itinerary"])
        .optional(),
      stayId: z.string().uuid().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid payload", code: "VALIDATION" };
  const record = await loadAgencyTripRecord(parsed.data.tripId, org.orgId);
  if (!record) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };

  const pack = (parsed.data.pack ?? "guest") as DocPack;
  const tripMeta = (await queryRaw(
    `SELECT land_sell_chh, sdf_sell_chh, vehicle_label, entry_gateway, o.name AS org_name
     FROM v2.agency_trips t
     JOIN v2.agency_orgs o ON o.id = t.agency_org_id
     WHERE t.id = '${sqlUuid(parsed.data.tripId)}'::uuid
     LIMIT 1`,
  )) as {
    land_sell_chh: string | number | null;
    sdf_sell_chh: string | number | null;
    vehicle_label: string | null;
    entry_gateway: string | null;
    org_name: string;
  }[];
  const meta = tripMeta[0];
  const land =
    meta?.land_sell_chh != null
      ? Number(meta.land_sell_chh)
      : (record.clientGrossSellChh ?? 0) - (record.sdfTotalChh ?? 0);
  const sdf =
    meta?.sdf_sell_chh != null
      ? Number(meta.sdf_sell_chh)
      : (record.sdfTotalChh ?? 0);

  const guestInput = {
    code: record.code,
    clientName: record.clientName,
    startDate: record.days[0]?.date ?? "",
    endDate: record.days[record.days.length - 1]?.date ?? "",
    paxAdults: record.paxAdults,
    paxChildren: record.paxChildren,
    vehicleLabel: meta?.vehicle_label,
    entryGateway: meta?.entry_gateway,
    landSellChh: land || null,
    sdfSellChh: sdf || null,
    agencyName: meta?.org_name ?? null,
    days: record.days,
    stays: record.stays.map((s) => ({
      propertyName: s.propertyName,
      checkIn: s.checkIn,
      checkOut: s.checkOut,
      mealPlan: s.mealPlan,
      dzongkhag: s.dzongkhag ?? null,
      source: s.source,
    })),
  };

  let html: string;
  let title: string;
  let docKind: string = pack;

  if (pack === "voucher") {
    const stay =
      (parsed.data.stayId
        ? record.stays.find((s) => s.id === parsed.data.stayId)
        : record.stays[0]) ?? null;
    if (!stay) return { ok: false, error: "No stay for voucher", code: "NOT_FOUND" };
    html = buildHotelVoucherHtml({
      tripCode: record.code,
      clientName: record.clientName,
      propertyName: stay.propertyName,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      mealPlan: stay.mealPlan,
      roomsCount: stay.roomsCount ?? 1,
      roomTypeName: stay.roomTypeName,
      confirmationNo: stay.confirmationNo,
      roomNumbers: stay.roomNumbers,
      source: stay.source ?? "manual",
      holdStatus: stay.holdStatus ?? "external",
      showRates: false,
    });
    title = `${record.code} voucher · ${stay.propertyName}`;
    await queryRaw(
      `UPDATE v2.agency_trip_stays SET voucher_html = '${sqlText(html)}', updated_at = now()
       WHERE id = '${sqlUuid(stay.id)}'::uuid`,
    );
  } else if (pack === "field") {
    html = buildFieldPackHtml({
      tripCode: record.code,
      clientName: record.clientName,
      startDate: guestInput.startDate,
      endDate: guestInput.endDate,
      guideName: record.staff.guideName,
      guidePhone: record.staff.guidePhone,
      driverName: record.staff.driverName,
      driverPhone: record.staff.driverPhone,
      vehiclePlate: record.staff.vehiclePlate,
      days: record.days,
      stays: record.stays.map((s) => ({
        propertyName: s.propertyName,
        checkIn: s.checkIn,
        checkOut: s.checkOut,
        mealPlan: s.mealPlan,
        confirmationNo: s.confirmationNo,
      })),
    });
    title = `${record.code} field pack`;
  } else if (pack === "receipt") {
    html = buildReceiptPackHtml({
      tripCode: record.code,
      clientName: record.clientName,
      landSellChh: land,
      sdfSellChh: sdf,
      paidChh: 0,
    });
    title = `${record.code} receipt`;
  } else if (pack === "ops") {
    html = buildOpsPackHtml({
      ...guestInput,
      staff: record.staff,
      staysDetailed: record.stays.map((s) => ({
        tripCode: record.code,
        clientName: record.clientName,
        propertyName: s.propertyName,
        checkIn: s.checkIn,
        checkOut: s.checkOut,
        mealPlan: s.mealPlan,
        roomsCount: s.roomsCount ?? 1,
        roomTypeName: s.roomTypeName,
        confirmationNo: s.confirmationNo,
        roomNumbers: s.roomNumbers,
        source: s.source ?? "manual",
        holdStatus: s.holdStatus ?? "external",
        showRates: true,
        nightlyNetChh: s.nightlyNetRateChh,
      })),
    });
    title = `${record.code} ops pack`;
  } else if (pack === "itinerary") {
    html = buildItineraryHtml({
      code: record.code,
      clientName: record.clientName,
      startDate: guestInput.startDate,
      endDate: guestInput.endDate,
      days: record.days,
    });
    title = `${record.code} itinerary`;
    docKind = "itinerary";
  } else {
    html = buildGuestLetterHtml(guestInput);
    title = `${record.code} guest letter`;
    docKind = "guest";
  }

  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const rows = (await queryRaw(
    `INSERT INTO v2.agency_trip_documents (
       trip_id, agency_org_id, doc_kind, title, content_html, status
     ) VALUES (
       '${safeTrip}'::uuid, '${safeOrg}'::uuid, '${sqlText(docKind)}', '${sqlText(title)}',
       '${sqlText(html)}', 'final'
     ) RETURNING id::text AS id`,
  )) as { id: string }[];
  return {
    ok: true,
    data: { documentId: rows[0]?.id, title, contentHtml: html, pack: docKind },
  };
});

registerCommand("agency.trip.voucher.generate", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "docs.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      stayId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid voucher payload", code: "VALIDATION" };

  const record = await loadAgencyTripRecord(parsed.data.tripId, org.orgId);
  if (!record) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  const stay = record.stays.find((s) => s.id === parsed.data.stayId);
  if (!stay) return { ok: false, error: "Stay not found", code: "NOT_FOUND" };

  const html = buildHotelVoucherHtml({
    tripCode: record.code,
    clientName: record.clientName,
    propertyName: stay.propertyName,
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    mealPlan: stay.mealPlan,
    roomsCount: stay.roomsCount ?? 1,
    roomTypeName: stay.roomTypeName,
    confirmationNo: stay.confirmationNo,
    roomNumbers: stay.roomNumbers,
    source: stay.source ?? "manual",
    holdStatus: stay.holdStatus ?? "external",
    showRates: false,
  });
  const title = `${record.code} voucher · ${stay.propertyName}`;
  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const safeStay = sqlUuid(stay.id)!;
  await queryRaw(
    `UPDATE v2.agency_trip_stays SET voucher_html = '${sqlText(html)}', updated_at = now()
     WHERE id = '${safeStay}'::uuid`,
  );
  const rows = (await queryRaw(
    `INSERT INTO v2.agency_trip_documents (
       trip_id, agency_org_id, doc_kind, title, content_html, status
     ) VALUES (
       '${safeTrip}'::uuid, '${safeOrg}'::uuid, 'voucher', '${sqlText(title)}',
       '${sqlText(html)}', 'final'
     ) RETURNING id::text AS id`,
  )) as { id: string }[];
  return {
    ok: true,
    data: { documentId: rows[0]?.id, title, contentHtml: html, stayId: stay.id },
  };
});

registerCommand("agency.trip.doc.get", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "docs.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ documentId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid documentId", code: "VALIDATION" };
  const safeOrg = sqlUuid(org.orgId)!;
  const safeDoc = sqlUuid(parsed.data.documentId)!;
  const rows = (await queryRaw(
    `SELECT id::text AS id, title, doc_kind, status, content_html
     FROM v2.agency_trip_documents
     WHERE id = '${safeDoc}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     LIMIT 1`,
  )) as { id: string; title: string; doc_kind: string; status: string; content_html: string }[];
  const doc = rows[0];
  if (!doc) return { ok: false, error: "Document not found", code: "NOT_FOUND" };
  return {
    ok: true,
    data: {
      id: doc.id,
      title: doc.title,
      docKind: doc.doc_kind,
      status: doc.status,
      contentHtml: doc.content_html,
    },
  };
});

/* ─── M10 shares ─── */

registerCommand("agency.trip.share.issue", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "shares.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      tier: z.enum(["agency", "guest", "guide", "driver", "hotel"]),
      label: z.string().trim().max(120).optional(),
      propertyIdFilter: z.string().uuid().optional().nullable(),
      hideRates: z.boolean().optional(),
      expiresInHours: z.number().int().min(1).max(24 * 90).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid share payload", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const { token, tokenHash } = mintShareToken();
  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const propFilter = parsed.data.propertyIdFilter
    ? `'${sqlUuid(parsed.data.propertyIdFilter)}'::uuid`
    : "NULL";
  const hours = parsed.data.expiresInHours ?? 72;
  const hide = parsed.data.hideRates !== false;
  const label = parsed.data.label ? `'${sqlText(parsed.data.label)}'` : "NULL";
  const rows = (await queryRaw(
    `INSERT INTO v2.agency_share_links (
       trip_id, agency_org_id, tier, token_hash, label, property_id_filter, hide_rates, expires_at
     ) VALUES (
       '${safeTrip}'::uuid, '${safeOrg}'::uuid, '${parsed.data.tier}', '${tokenHash}',
       ${label}, ${propFilter}, ${hide}, now() + interval '${hours} hours'
     ) RETURNING id::text AS id, expires_at::text AS expires_at`,
  )) as { id: string; expires_at: string }[];
  return {
    ok: true,
    data: {
      shareId: rows[0]?.id,
      token,
      tier: parsed.data.tier,
      expiresAt: rows[0]?.expires_at,
      path: `/trip-share/${token}`,
    },
  };
});

registerCommand("agency.trip.share.revoke", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "shares.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ shareId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid shareId", code: "VALIDATION" };
  const safeOrg = sqlUuid(org.orgId)!;
  const safeShare = sqlUuid(parsed.data.shareId)!;
  const rows = (await queryRaw(
    `UPDATE v2.agency_share_links SET revoked_at = now()
     WHERE id = '${safeShare}'::uuid AND agency_org_id = '${safeOrg}'::uuid AND revoked_at IS NULL
     RETURNING id::text AS id`,
  )) as { id: string }[];
  if (!rows[0]) return { ok: false, error: "Share not found or already revoked", code: "NOT_FOUND" };
  return { ok: true, data: { shareId: rows[0].id } };
});

registerCommand("agency.trip.share.open", async (raw, _ctx) => {
  /* Public — no agency org claim; token is the capability */
  const parsed = z.object({ token: z.string().min(10).max(200) }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid token", code: "VALIDATION" };
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const hash = hashShareToken(parsed.data.token);
  const links = (await queryRaw(
    `SELECT id::text AS id, trip_id::text AS trip_id, agency_org_id::text AS agency_org_id,
            tier, property_id_filter::text AS property_id_filter, hide_rates,
            expires_at::text AS expires_at, revoked_at::text AS revoked_at
     FROM v2.agency_share_links WHERE token_hash = '${hash}' LIMIT 1`,
  )) as {
    id: string;
    trip_id: string;
    agency_org_id: string;
    tier: string;
    property_id_filter: string | null;
    hide_rates: boolean;
    expires_at: string | null;
    revoked_at: string | null;
  }[];
  const link = links[0];
  if (!link || link.revoked_at) {
    return { ok: false, error: "Share link invalid", code: "SHARE_INVALID" };
  }
  if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) {
    return { ok: false, error: "Share link expired", code: "SHARE_EXPIRED" };
  }
  const record = await loadAgencyTripRecord(link.trip_id, link.agency_org_id);
  if (!record) return { ok: false, error: "Trip missing", code: "NOT_FOUND" };
  const projected = projectShareTier(record, link.tier as ShareTier, {
    hideRates: link.hide_rates,
    propertyIdFilter: link.property_id_filter ?? undefined,
  });

  const tripMeta = (await queryRaw(
    `SELECT land_sell_chh, sdf_sell_chh, vehicle_label, entry_gateway, o.name AS org_name
     FROM v2.agency_trips t
     JOIN v2.agency_orgs o ON o.id = t.agency_org_id
     WHERE t.id = '${sqlUuid(link.trip_id)}'::uuid
     LIMIT 1`,
  )) as {
    land_sell_chh: string | number | null;
    sdf_sell_chh: string | number | null;
    vehicle_label: string | null;
    entry_gateway: string | null;
    org_name: string;
  }[];
  const meta = tripMeta[0];
  const guestHtml = buildGuestLetterHtml({
    code: record.code,
    clientName: record.clientName,
    startDate: record.days[0]?.date ?? "",
    endDate: record.days[record.days.length - 1]?.date ?? "",
    paxAdults: record.paxAdults,
    paxChildren: record.paxChildren,
    vehicleLabel: meta?.vehicle_label,
    entryGateway: meta?.entry_gateway,
    landSellChh:
      meta?.land_sell_chh == null ? record.clientGrossSellChh : Number(meta.land_sell_chh),
    sdfSellChh: meta?.sdf_sell_chh == null ? record.sdfTotalChh : Number(meta.sdf_sell_chh),
    agencyName: meta?.org_name ?? null,
    days: record.days,
    stays: record.stays.map((s) => ({
      propertyName: s.propertyName,
      checkIn: s.checkIn,
      checkOut: s.checkOut,
      mealPlan: s.mealPlan,
      dzongkhag: s.dzongkhag ?? null,
      source: s.source,
    })),
  });

  return {
    ok: true,
    data: { tier: link.tier, trip: projected, guestHtml },
  };
});

registerCommand("agency.trip.share.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "shares.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ tripId: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid tripId", code: "VALIDATION" };
  if (!(await assertTripOwned(parsed.data.tripId, org.orgId))) {
    return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  }
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const rows = (await queryRaw(
    `SELECT id::text AS id, tier, label, expires_at::text AS expires_at,
            revoked_at::text AS revoked_at, created_at::text AS created_at
     FROM v2.agency_share_links WHERE trip_id = '${safeTrip}'::uuid
     ORDER BY created_at DESC`,
  )) as Record<string, unknown>[];
  return {
    ok: true,
    data: {
      shares: rows.map((r) => ({
        id: String(r.id),
        tier: String(r.tier),
        label: r.label ? String(r.label) : null,
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        revokedAt: r.revoked_at ? String(r.revoked_at) : null,
        createdAt: String(r.created_at),
      })),
    },
  };
});

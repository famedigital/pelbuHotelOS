/**
 * M05 — agency.trip.* commands (header + days) + T1 applyTemplate
 */
import {
  agencyOrgIdFromActor,
  applyTripTemplate,
  expandTripCalendarDays,
  findCatalogHotelByHint,
  permission,
} from "@hos-v2/domain";
import { queryRaw, requireDb } from "@hos-v2/db";
import { z } from "zod";
import { assertPermission, idempotencyKeySchema } from "../platform/command.js";
import { ensureCatalogSeeded } from "./agency-catalog.js";
import { registerCommand } from "./registry.js";

function sqlUuid(id: string): string | null {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return null;
  return parsed.data.replace(/'/g, "''");
}

function sqlText(value: string): string {
  return value.replace(/'/g, "''");
}

const tripStatusSchema = z.enum([
  "draft",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
]);

type TripRow = {
  id: string;
  code: string;
  client_name: string;
  pax_adults: number;
  pax_children: number;
  dietary_notes: string | null;
  arrival_flight: string | null;
  status: string;
  start_date: string;
  end_date: string;
  client_gross_sell_chh: string | number | null;
  sdf_total_chh: string | number | null;
  version: number;
  template_id?: string | null;
  land_sell_chh?: string | number | null;
  sdf_sell_chh?: string | number | null;
  vehicle_label?: string | null;
  entry_gateway?: string | null;
};

type DayRow = {
  id: string;
  day_index: number;
  date: string;
  title: string;
  narrative: string;
  overnight_dzongkhag: string | null;
  move?: string | null;
  sights?: string[] | null;
  meals?: string | null;
  activity_ids?: string[] | null;
  stay_id?: string | null;
};

function mapTrip(r: TripRow) {
  return {
    id: r.id,
    code: r.code,
    clientName: r.client_name,
    paxAdults: Number(r.pax_adults),
    paxChildren: Number(r.pax_children),
    dietaryNotes: r.dietary_notes,
    arrivalFlight: r.arrival_flight,
    status: r.status as z.infer<typeof tripStatusSchema>,
    startDate: r.start_date,
    endDate: r.end_date,
    clientGrossSellChh:
      r.client_gross_sell_chh == null ? null : Number(r.client_gross_sell_chh),
    sdfTotalChh: r.sdf_total_chh == null ? null : Number(r.sdf_total_chh),
    templateId: r.template_id ?? null,
    landSellChh: r.land_sell_chh == null ? null : Number(r.land_sell_chh),
    sdfSellChh: r.sdf_sell_chh == null ? null : Number(r.sdf_sell_chh),
    vehicleLabel: r.vehicle_label ?? null,
    entryGateway: r.entry_gateway ?? null,
    version: Number(r.version),
  };
}

function mapDay(r: DayRow) {
  return {
    id: r.id,
    dayIndex: Number(r.day_index),
    date: r.date,
    title: r.title,
    narrative: r.narrative,
    overnightDzongkhag: r.overnight_dzongkhag,
    move: r.move ?? "",
    sights: Array.isArray(r.sights) ? r.sights : [],
    meals: r.meals ?? "",
    activityIds: Array.isArray(r.activity_ids) ? r.activity_ids : [],
    stayId: r.stay_id ?? null,
  };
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

const tripSelect = `id::text AS id, code, client_name, pax_adults, pax_children,
  dietary_notes, arrival_flight, status,
  start_date::text AS start_date, end_date::text AS end_date,
  client_gross_sell_chh, sdf_total_chh, version,
  template_id::text AS template_id, land_sell_chh, sdf_sell_chh,
  vehicle_label, entry_gateway`;

const daySelect = `id::text AS id, day_index, date::text AS date, title, narrative, overnight_dzongkhag,
  move, sights, meals, activity_ids, stay_id::text AS stay_id`;

registerCommand("agency.trip.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const safe = sqlUuid(org.orgId);
  if (!safe) return { ok: false, error: "Invalid org", code: "VALIDATION" };
  const input = z
    .object({ includeCancelled: z.boolean().optional() })
    .safeParse(raw ?? {});
  const includeCancelled = input.success && input.data.includeCancelled === true;

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `SELECT ${tripSelect}
     FROM v2.agency_trips
     WHERE agency_org_id = '${safe}'::uuid
       ${includeCancelled ? "" : "AND status <> 'cancelled'"}
     ORDER BY start_date DESC, code DESC
     LIMIT 100`,
  )) as TripRow[];

  return { ok: true, data: { trips: rows.map(mapTrip) } };
});

registerCommand("agency.trip.get", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z.object({ id: z.string().uuid() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid trip id", code: "VALIDATION" };
  const safeOrg = sqlUuid(org.orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) return { ok: false, error: "Invalid id", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const trips = (await queryRaw(
    `SELECT ${tripSelect}
     FROM v2.agency_trips
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     LIMIT 1`,
  )) as TripRow[];
  const trip = trips[0];
  if (!trip) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };

  const days = (await queryRaw(
    `SELECT ${daySelect}
     FROM v2.agency_trip_days
     WHERE trip_id = '${safeId}'::uuid
     ORDER BY day_index ASC`,
  )) as DayRow[];

  return { ok: true, data: { trip: mapTrip(trip), days: days.map(mapDay) } };
});

registerCommand("agency.trip.create", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      clientName: z.string().trim().min(1).max(200),
      paxAdults: z.number().int().min(0).max(200).optional(),
      paxChildren: z.number().int().min(0).max(200).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dayCount: z.number().int().min(1).max(30),
      dietaryNotes: z.string().trim().max(1000).optional().nullable(),
      arrivalFlight: z.string().trim().max(80).optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid trip payload", code: "VALIDATION" };
  }

  let calendar;
  try {
    calendar = expandTripCalendarDays(parsed.data.startDate, parsed.data.dayCount);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "INVALID_TRIP";
    return { ok: false, error: msg, code: "VALIDATION" };
  }

  const safeOrg = sqlUuid(org.orgId);
  if (!safeOrg) return { ok: false, error: "Invalid org", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const d = parsed.data;
  const endDate = calendar[calendar.length - 1]!.date;
  const year = Number(d.startDate.slice(0, 4));
  const adults = d.paxAdults ?? 1;
  const children = d.paxChildren ?? 0;
  const dietary = d.dietaryNotes ? `'${sqlText(d.dietaryNotes)}'` : "NULL";
  const flight = d.arrivalFlight ? `'${sqlText(d.arrivalFlight)}'` : "NULL";
  const valuesSql = calendar
    .map(
      (c) =>
        `(${c.dayIndex}, '${c.date}'::date, 'Day ${c.dayIndex + 1}', '')`,
    )
    .join(", ");

  try {
    const rows = (await queryRaw(
      `WITH bumped AS (
         UPDATE v2.agency_orgs
         SET trip_seq = trip_seq + 1, updated_at = now()
         WHERE id = '${safeOrg}'::uuid
         RETURNING trip_seq
       ),
       inserted AS (
         INSERT INTO v2.agency_trips (
           agency_org_id, code, client_name, pax_adults, pax_children,
           dietary_notes, arrival_flight, status, start_date, end_date
         )
         SELECT
           '${safeOrg}'::uuid,
           'TRP-${year}-' || lpad(bumped.trip_seq::text, 4, '0'),
           '${sqlText(d.clientName)}',
           ${adults},
           ${children},
           ${dietary},
           ${flight},
           'draft',
           '${d.startDate}'::date,
           '${endDate}'::date
         FROM bumped
         RETURNING id, code, client_name, pax_adults, pax_children,
           dietary_notes, arrival_flight, status,
           start_date, end_date, client_gross_sell_chh, sdf_total_chh, version
       ),
       days AS (
         INSERT INTO v2.agency_trip_days (
           trip_id, day_index, date, title, narrative, overnight_dzongkhag
         )
         SELECT
           inserted.id,
           v.day_index,
           v.d,
           v.title,
           v.narrative,
           NULL
         FROM inserted
         CROSS JOIN (VALUES ${valuesSql}) AS v(day_index, d, title, narrative)
         RETURNING id, day_index, date, title, narrative, overnight_dzongkhag
       )
       SELECT
         (SELECT row_to_json(i) FROM (
            SELECT id::text AS id, code, client_name, pax_adults, pax_children,
                   dietary_notes, arrival_flight, status,
                   start_date::text AS start_date, end_date::text AS end_date,
                   client_gross_sell_chh, sdf_total_chh, version
            FROM inserted
         ) i) AS trip_json,
         (SELECT coalesce(json_agg(row_to_json(x) ORDER BY x.day_index), '[]'::json)
          FROM (
            SELECT id::text AS id, day_index, date::text AS date, title, narrative, overnight_dzongkhag
            FROM days
          ) x) AS days_json`,
    )) as { trip_json: TripRow; days_json: DayRow[] }[];

    const row = rows[0];
    if (!row?.trip_json) {
      return { ok: false, error: "Trip create failed", code: "DB" };
    }
    const trip = mapTrip(row.trip_json);
    const days = Array.isArray(row.days_json) ? row.days_json.map(mapDay) : [];
    ctx.audit({
      action: "agency.trip.create",
      entityType: "agency_trip",
      entityId: trip.id,
    });
    return { ok: true, data: { trip, days } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[agency.trip.create]", msg);
    return { ok: false, error: "Trip create failed", code: "DB" };
  }
});

registerCommand("agency.trip.update", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      id: z.string().uuid(),
      clientName: z.string().trim().min(1).max(200).optional(),
      paxAdults: z.number().int().min(0).max(200).optional(),
      paxChildren: z.number().int().min(0).max(200).optional(),
      dietaryNotes: z.string().trim().max(1000).optional().nullable(),
      arrivalFlight: z.string().trim().max(80).optional().nullable(),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid trip update", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) return { ok: false, error: "Invalid id", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const sets: string[] = ["updated_at = now()", "version = version + 1"];
  const d = parsed.data;
  if (d.clientName != null) sets.push(`client_name = '${sqlText(d.clientName)}'`);
  if (d.paxAdults != null) sets.push(`pax_adults = ${d.paxAdults}`);
  if (d.paxChildren != null) sets.push(`pax_children = ${d.paxChildren}`);
  if (d.dietaryNotes !== undefined) {
    sets.push(
      d.dietaryNotes ? `dietary_notes = '${sqlText(d.dietaryNotes)}'` : "dietary_notes = NULL",
    );
  }
  if (d.arrivalFlight !== undefined) {
    sets.push(
      d.arrivalFlight
        ? `arrival_flight = '${sqlText(d.arrivalFlight)}'`
        : "arrival_flight = NULL",
    );
  }

  const rows = (await queryRaw(
    `UPDATE v2.agency_trips
     SET ${sets.join(", ")}
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING ${tripSelect}`,
  )) as TripRow[];
  const trip = rows[0];
  if (!trip) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  return { ok: true, data: { trip: mapTrip(trip) } };
});

registerCommand("agency.trip.setStatus", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      id: z.string().uuid(),
      status: tripStatusSchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid status payload", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  const safeId = sqlUuid(parsed.data.id);
  if (!safeOrg || !safeId) return { ok: false, error: "Invalid id", code: "VALIDATION" };

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const rows = (await queryRaw(
    `UPDATE v2.agency_trips
     SET status = '${parsed.data.status}', updated_at = now(), version = version + 1
     WHERE id = '${safeId}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     RETURNING ${tripSelect}`,
  )) as TripRow[];
  const trip = rows[0];
  if (!trip) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  return { ok: true, data: { trip: mapTrip(trip) } };
});

registerCommand("agency.trip.day.update", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      dayId: z.string().uuid(),
      title: z.string().trim().max(200).optional(),
      narrative: z.string().trim().max(8000).optional(),
      overnightDzongkhag: z.string().trim().max(120).optional().nullable(),
      move: z.string().trim().max(200).optional(),
      sights: z.array(z.string().trim().max(120)).max(20).optional(),
      meals: z.string().trim().max(500).optional(),
      activityIds: z.array(z.string().trim().max(80)).max(30).optional(),
      stayId: z.string().uuid().optional().nullable(),
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid day update", code: "VALIDATION" };
  }
  const safeOrg = sqlUuid(org.orgId);
  const safeTrip = sqlUuid(parsed.data.tripId);
  const safeDay = sqlUuid(parsed.data.dayId);
  if (!safeOrg || !safeTrip || !safeDay) {
    return { ok: false, error: "Invalid id", code: "VALIDATION" };
  }

  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const owned = (await queryRaw(
    `SELECT 1 FROM v2.agency_trips
     WHERE id = '${safeTrip}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     LIMIT 1`,
  )) as unknown[];
  if (!owned.length) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };

  const sets: string[] = ["updated_at = now()"];
  const d = parsed.data;
  if (d.title != null) sets.push(`title = '${sqlText(d.title)}'`);
  if (d.narrative != null) sets.push(`narrative = '${sqlText(d.narrative)}'`);
  if (d.move != null) sets.push(`move = '${sqlText(d.move)}'`);
  if (d.meals != null) sets.push(`meals = '${sqlText(d.meals)}'`);
  if (d.sights != null) {
    const arr = d.sights.map((s) => `'${sqlText(s)}'`).join(",");
    sets.push(`sights = ARRAY[${arr}]::text[]`);
  }
  if (d.activityIds != null) {
    const arr = d.activityIds.map((s) => `'${sqlText(s)}'`).join(",");
    sets.push(`activity_ids = ARRAY[${arr}]::text[]`);
  }
  if (d.stayId !== undefined) {
    sets.push(d.stayId ? `stay_id = '${sqlUuid(d.stayId)}'::uuid` : "stay_id = NULL");
  }
  if (d.overnightDzongkhag !== undefined) {
    sets.push(
      d.overnightDzongkhag
        ? `overnight_dzongkhag = '${sqlText(d.overnightDzongkhag)}'`
        : "overnight_dzongkhag = NULL",
    );
  }
  if (sets.length === 1) {
    return { ok: false, error: "No day fields to update", code: "VALIDATION" };
  }

  const rows = (await queryRaw(
    `UPDATE v2.agency_trip_days
     SET ${sets.join(", ")}
     WHERE id = '${safeDay}'::uuid AND trip_id = '${safeTrip}'::uuid
     RETURNING ${daySelect}`,
  )) as DayRow[];
  const day = rows[0];
  if (!day) return { ok: false, error: "Day not found", code: "NOT_FOUND" };

  await queryRaw(
    `UPDATE v2.agency_trips
     SET updated_at = now(), version = version + 1
     WHERE id = '${safeTrip}'::uuid AND agency_org_id = '${safeOrg}'::uuid`,
  );

  return { ok: true, data: { day: mapDay(day) } };
});

registerCommand("agency.trip.createFromTemplate", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      templateId: z.string().trim().min(1).max(80),
      clientName: z.string().trim().min(1).max(200),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      paxAdults: z.number().int().min(0).max(200).optional(),
      paxChildren: z.number().int().min(0).max(200).optional(),
      seedCatalogStays: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid template trip payload", code: "VALIDATION" };
  }

  let applied;
  try {
    applied = applyTripTemplate(parsed.data.templateId, parsed.data.startDate);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "TEMPLATE_ERROR";
    return { ok: false, error: msg, code: "VALIDATION" };
  }

  const safeOrg = sqlUuid(org.orgId);
  if (!safeOrg) return { ok: false, error: "Invalid org", code: "VALIDATION" };
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  try {
    await ensureCatalogSeeded();
  } catch (err) {
    console.error("[agency.trip.createFromTemplate] seed", err);
  }

  const d = parsed.data;
  const adults = d.paxAdults ?? applied.template.pax;
  const children = d.paxChildren ?? 0;
  const year = Number(d.startDate.slice(0, 4));
  const templateUuid = sqlUuid(applied.template.id);

  const dayValues = applied.days
    .map((day) => {
      const sights = day.sights.map((s) => `'${sqlText(s)}'`).join(",");
      return `(${day.dayIndex}, '${day.date}'::date, '${sqlText(day.title)}', '${sqlText(day.narrative)}',
        '${sqlText(day.overnightDzongkhag)}', '${sqlText(day.move)}',
        ARRAY[${sights}]::text[], '${sqlText(day.meals)}')`;
    })
    .join(", ");

  try {
    const rows = (await queryRaw(
      `WITH bumped AS (
         UPDATE v2.agency_orgs
         SET trip_seq = trip_seq + 1, updated_at = now()
         WHERE id = '${safeOrg}'::uuid
         RETURNING trip_seq
       ),
       inserted AS (
         INSERT INTO v2.agency_trips (
           agency_org_id, code, client_name, pax_adults, pax_children,
           status, start_date, end_date, template_id,
           land_sell_chh, sdf_sell_chh, client_gross_sell_chh, sdf_total_chh,
           vehicle_label, entry_gateway
         )
         SELECT
           '${safeOrg}'::uuid,
           'TRP-${year}-' || lpad(bumped.trip_seq::text, 4, '0'),
           '${sqlText(d.clientName)}',
           ${adults},
           ${children},
           'draft',
           '${d.startDate}'::date,
           '${applied.endDate}'::date,
           ${templateUuid ? `'${templateUuid}'::uuid` : "NULL"},
           ${applied.landSellChh},
           ${applied.sdfSellChh},
           ${applied.landSellChh + applied.sdfSellChh},
           ${applied.sdfSellChh},
           '${sqlText(applied.vehicleLabel)}',
           '${sqlText(applied.entryGateway)}'
         FROM bumped
         RETURNING id
       ),
       days AS (
         INSERT INTO v2.agency_trip_days (
           trip_id, day_index, date, title, narrative, overnight_dzongkhag, move, sights, meals
         )
         SELECT inserted.id, v.day_index, v.d, v.title, v.narrative, v.odz, v.move, v.sights, v.meals
         FROM inserted
         CROSS JOIN (VALUES ${dayValues}) AS v(day_index, d, title, narrative, odz, move, sights, meals)
         RETURNING id
       )
       SELECT id::text AS id FROM inserted`,
    )) as { id: string }[];

    const tripId = rows[0]?.id;
    if (!tripId) return { ok: false, error: "Trip create failed", code: "DB" };
    const safeTrip = sqlUuid(tripId)!;

    for (const line of applied.budgetLines) {
      const kind = line.kind === "agency" ? "misc" : line.kind === "other" ? "misc" : line.kind;
      await queryRaw(
        `INSERT INTO v2.agency_trip_budget_lines (
           trip_id, agency_org_id, kind, label, qty, unit_chh, amount_chh, is_client_visible, sort_order
         ) VALUES (
           '${safeTrip}'::uuid, '${safeOrg}'::uuid, '${kind}', '${sqlText(line.label)}',
           ${line.qty}, ${line.unitChh}, ${line.amountChh}, ${line.isClientVisible}, ${line.sortOrder}
         )`,
      );
    }

    const seedStays = d.seedCatalogStays !== false;
    if (seedStays) {
      for (const plan of applied.stayPlans) {
        const hint = plan.catalogHint ?? plan.name;
        const hotel = findCatalogHotelByHint(hint);
        const catalogId = hotel ? sqlUuid(hotel.id) : null;
        const propName = hotel?.name ?? plan.name;
        const dz = hotel?.dzongkhag ?? plan.city;
        await queryRaw(
          `INSERT INTO v2.agency_trip_stays (
             trip_id, agency_org_id, property_id, property_name, room_type_name,
             check_in, check_out, meal_plan, rooms_count, hold_status, source,
             catalog_hotel_id, dzongkhag
           ) VALUES (
             '${safeTrip}'::uuid, '${safeOrg}'::uuid, NULL,
             '${sqlText(propName)}', 'TBD',
             '${plan.checkIn}'::date, '${plan.checkOut}'::date, 'MAP', 1, 'external', 'catalog',
             ${catalogId ? `'${catalogId}'::uuid` : "NULL"},
             '${sqlText(dz)}'
           )`,
        );
      }
    }

    const tripRows = (await queryRaw(
      `SELECT ${tripSelect} FROM v2.agency_trips WHERE id = '${safeTrip}'::uuid`,
    )) as TripRow[];
    const dayRows = (await queryRaw(
      `SELECT ${daySelect} FROM v2.agency_trip_days WHERE trip_id = '${safeTrip}'::uuid ORDER BY day_index`,
    )) as DayRow[];

    ctx.audit({
      action: "agency.trip.createFromTemplate",
      entityType: "agency_trip",
      entityId: tripId,
    });

    return {
      ok: true,
      data: {
        trip: mapTrip(tripRows[0]!),
        days: dayRows.map(mapDay),
        templateSlug: applied.template.slug,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[agency.trip.createFromTemplate]", msg);
    return { ok: false, error: "Template trip create failed", code: "DB" };
  }
});

registerCommand("agency.trip.applyTemplate", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.write"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({
      tripId: z.string().uuid(),
      templateId: z.string().trim().min(1).max(80),
      idempotencyKey: idempotencyKeySchema,
    })
    .safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Invalid applyTemplate payload", code: "VALIDATION" };
  }

  const safeOrg = sqlUuid(org.orgId)!;
  const safeTrip = sqlUuid(parsed.data.tripId)!;
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  const existing = (await queryRaw(
    `SELECT start_date::text AS start_date, status
     FROM v2.agency_trips
     WHERE id = '${safeTrip}'::uuid AND agency_org_id = '${safeOrg}'::uuid
     LIMIT 1`,
  )) as { start_date: string; status: string }[];
  const trip = existing[0];
  if (!trip) return { ok: false, error: "Trip not found", code: "NOT_FOUND" };
  if (trip.status === "cancelled") {
    return { ok: false, error: "Cannot apply template to cancelled trip", code: "VALIDATION" };
  }

  let applied;
  try {
    applied = applyTripTemplate(parsed.data.templateId, trip.start_date);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "TEMPLATE_ERROR";
    return { ok: false, error: msg, code: "VALIDATION" };
  }

  const templateUuid = sqlUuid(applied.template.id);
  await queryRaw(`DELETE FROM v2.agency_trip_days WHERE trip_id = '${safeTrip}'::uuid`);
  for (const day of applied.days) {
    const sights = day.sights.map((s) => `'${sqlText(s)}'`).join(",");
    await queryRaw(
      `INSERT INTO v2.agency_trip_days (
         trip_id, day_index, date, title, narrative, overnight_dzongkhag, move, sights, meals
       ) VALUES (
         '${safeTrip}'::uuid, ${day.dayIndex}, '${day.date}'::date,
         '${sqlText(day.title)}', '${sqlText(day.narrative)}',
         '${sqlText(day.overnightDzongkhag)}', '${sqlText(day.move)}',
         ARRAY[${sights}]::text[], '${sqlText(day.meals)}'
       )`,
    );
  }
  await queryRaw(
    `UPDATE v2.agency_trips SET
       end_date = '${applied.endDate}'::date,
       template_id = ${templateUuid ? `'${templateUuid}'::uuid` : "NULL"},
       land_sell_chh = ${applied.landSellChh},
       sdf_sell_chh = ${applied.sdfSellChh},
       client_gross_sell_chh = ${applied.landSellChh + applied.sdfSellChh},
       sdf_total_chh = ${applied.sdfSellChh},
       vehicle_label = '${sqlText(applied.vehicleLabel)}',
       entry_gateway = '${sqlText(applied.entryGateway)}',
       updated_at = now(), version = version + 1
     WHERE id = '${safeTrip}'::uuid`,
  );

  const tripRows = (await queryRaw(
    `SELECT ${tripSelect} FROM v2.agency_trips WHERE id = '${safeTrip}'::uuid`,
  )) as TripRow[];
  const dayRows = (await queryRaw(
    `SELECT ${daySelect} FROM v2.agency_trip_days WHERE trip_id = '${safeTrip}'::uuid ORDER BY day_index`,
  )) as DayRow[];

  return {
    ok: true,
    data: { trip: mapTrip(tripRows[0]!), days: dayRows.map(mapDay) },
  };
});

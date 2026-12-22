/**
 * Hotel OS v2 Operational Suite (Phases 1-4):
 * - Phase 1: Bulk TA Settlement register (writes go through finance.bulkAgentSettlement)
 * - Phase 2: 4 Daily Printouts Pack, 09:30 AM Owner Brief, Digital Shift Handover Register
 * - Phase 3: Nightly Bar Bottle Audit (expected ml vs physical ml variance)
 * - Phase 4: 3-Strike Disciplinary Log & Multi-Property Owner Rollup
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { queryParams, requireDb } from "@hos-v2/db";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";

function requireSession(req: { headers: { authorization?: string } }) {
  const gate = requireDb();
  if (!gate.ok) return { ok: false as const, code: 503, error: "DATABASE_REQUIRED" };
  const token = bearerToken(req.headers.authorization);
  const session = token ? verifyDeskToken(token) : null;
  if (!session) return { ok: false as const, code: 401, error: "Sign in required" };
  return { ok: true as const, session };
}

const handoverBody = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  windowCode: z.enum(["morning_07_08", "afternoon_15_16", "evening_21_22"]),
  cashCounted: z.number().min(0),
  expectedCash: z.number().min(0).optional().nullable(),
  keysHandedOver: z.number().int().min(0).default(0),
  pendingCheckouts: z.number().int().min(0).default(0),
  openComplaints: z.string().max(800).optional().nullable(),
  notes: z.string().max(800).optional().nullable(),
  outgoingStaff: z.string().min(1).max(120),
  incomingStaff: z.string().max(120).optional().nullable(),
});

const barAuditBody = z.object({
  auditDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  itemName: z.string().min(1).max(160),
  skuCode: z.string().max(64).optional().nullable(),
  bottleMl: z.number().int().positive().default(750),
  expectedMl: z.number().min(0),
  physicalMl: z.number().min(0),
  notes: z.string().max(400).optional().nullable(),
});

const disciplineBody = z.object({
  staffId: z.string().uuid().optional().nullable(),
  staffName: z.string().min(1).max(120),
  department: z.string().min(1).max(80),
  strikeLevel: z.number().int().min(1).max(3),
  incidentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().min(3).max(800),
  acknowledged: z.boolean().default(false),
});

export async function registerHotelOpsSuiteRoutes(app: FastifyInstance) {
  // ---- PHASE 1: Bulk TA Settlement ----
  app.get("/v1/ops/bulk-settlements", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const rows = await queryParams(
      `SELECT s.id::text, s.agent_name, s.channel, s.reference_no, s.gross_amount, s.tds_amount, s.net_received,
              s.received_date::text, s.notes, s.created_by, s.created_at,
              (SELECT count(*)::int FROM v2.ta_bulk_settlement_lines l WHERE l.settlement_id = s.id) AS folio_count
       FROM v2.ta_bulk_settlements s
       WHERE s.property_id = $1::uuid
       ORDER BY s.received_date DESC, s.created_at DESC
       LIMIT 100`,
      [auth.session.propertyId],
    );
    return reply.send({ ok: true, settlements: rows });
  });

  // ---- PHASE 2: 4 Mandatory Daily Printouts Pack ----
  app.get("/v1/ops/daily-print-pack", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const pid = auth.session.propertyId;
    const q = (req.query as { date?: string }) || {};
    const targetDate = q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : null;

    const [arrivals, departures, inHouse, hkBoard] = await Promise.all([
      queryParams(
        `SELECT b.id::text, b.code, b.status, b.check_in::text, b.check_out::text,
                COALESCE(g.full_name, 'Guest') AS guest_name, COALESCE(a.name, 'Direct / Walk-in') AS agent_name
         FROM v2.bookings b
         LEFT JOIN v2.guests g ON g.id = b.guest_id
         LEFT JOIN v2.agents a ON a.id = b.agent_id
         WHERE b.property_id = $1::uuid
           AND b.check_in = COALESCE($2::date, CURRENT_DATE)
           AND b.status <> 'cancelled'
         ORDER BY b.created_at ASC`,
        [pid, targetDate],
      ),
      queryParams(
        `SELECT b.id::text, b.code, b.status, b.check_in::text, b.check_out::text,
                COALESCE(g.full_name, 'Guest') AS guest_name, COALESCE(a.name, 'Direct / Walk-in') AS agent_name
         FROM v2.bookings b
         LEFT JOIN v2.guests g ON g.id = b.guest_id
         LEFT JOIN v2.agents a ON a.id = b.agent_id
         WHERE b.property_id = $1::uuid
           AND b.check_out = COALESCE($2::date, CURRENT_DATE)
           AND b.status <> 'cancelled'
         ORDER BY b.created_at ASC`,
        [pid, targetDate],
      ),
      queryParams(
        `SELECT b.id::text, b.code, b.check_in::text, b.check_out::text,
                COALESCE(g.full_name, 'Guest') AS guest_name, COALESCE(a.name, 'Direct / Walk-in') AS agent_name
         FROM v2.bookings b
         LEFT JOIN v2.guests g ON g.id = b.guest_id
         LEFT JOIN v2.agents a ON a.id = b.agent_id
         WHERE b.property_id = $1::uuid
           AND b.status = 'checked_in'
         ORDER BY b.check_out ASC`,
        [pid],
      ),
      queryParams(
        `SELECT r.number, r.floor, r.hk_status, rt.name AS room_type
         FROM v2.rooms r
         LEFT JOIN v2.room_types rt ON rt.id = r.room_type_id
         WHERE r.property_id = $1::uuid
         ORDER BY r.floor NULLS LAST, r.number ASC`,
        [pid],
      ),
    ]);

    return reply.send({
      ok: true,
      date: targetDate ?? new Date().toISOString().slice(0, 10),
      arrivals,
      departures,
      breakfastHeadcount: inHouse,
      housekeepingBoard: hkBoard,
    });
  });

  // ---- PHASE 2: 09:30 AM Owner 3-Number Brief ----
  app.get("/v1/ops/owner-brief", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const pid = auth.session.propertyId;
    const [revRow] = await queryParams<{ yesterday_rev: string }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS yesterday_rev
       FROM v2.payments
       WHERE property_id = $1::uuid AND created_at::date = CURRENT_DATE - 1
         AND method <> 'tds'`,
      [pid],
    );
    const [arrRow] = await queryParams<{ todays_arrivals: number }>(
      `SELECT count(*)::int AS todays_arrivals
       FROM v2.bookings
       WHERE property_id = $1::uuid AND check_in = CURRENT_DATE AND status <> 'cancelled'`,
      [pid],
    );
    const [openRow] = await queryParams<{ open_strikes: number }>(
      `SELECT count(*)::int AS open_strikes
       FROM v2.disciplinary_logs
       WHERE property_id = $1::uuid AND incident_date >= CURRENT_DATE - 30`,
      [pid],
    );
    const [unbilledRow] = await queryParams<{ unbilled_count: number }>(
      `SELECT count(*)::int AS unbilled_count
       FROM v2.bookings
       WHERE property_id = $1::uuid AND status = 'checked_out' AND check_out >= CURRENT_DATE - 7`,
      [pid],
    );
    return reply.send({
      ok: true,
      yesterdayRevenue: Number(revRow?.yesterday_rev ?? 0),
      todaysArrivals: arrRow?.todays_arrivals ?? 0,
      recentStaffIssues: openRow?.open_strikes ?? 0,
      recentCheckouts: unbilledRow?.unbilled_count ?? 0,
    });
  });

  // ---- PHASE 2: Digital Shift Handover Register ----
  app.get("/v1/ops/shift-handovers", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const rows = await queryParams(
      `SELECT id::text, business_date::text, window_code, cash_counted, expected_cash,
              keys_handed_over, pending_checkouts, open_complaints, notes,
              outgoing_staff, incoming_staff, hod_reviewed_by, hod_reviewed_at, created_at
       FROM v2.shift_handovers
       WHERE property_id = $1::uuid
       ORDER BY business_date DESC, created_at DESC
       LIMIT 60`,
      [auth.session.propertyId],
    );
    return reply.send({ ok: true, handovers: rows });
  });

  app.post("/v1/ops/shift-handovers", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const parsed = handoverBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Invalid handover payload", issues: parsed.error.issues });
    }
    const b = parsed.data;
    const rows = await queryParams<{ id: string }>(
      `INSERT INTO v2.shift_handovers
         (property_id, business_date, window_code, cash_counted, expected_cash, keys_handed_over, pending_checkouts, open_complaints, notes, outgoing_staff, incoming_staff)
       VALUES ($1::uuid, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id::text AS id`,
      [
        auth.session.propertyId,
        b.businessDate ?? null,
        b.windowCode,
        b.cashCounted,
        b.expectedCash ?? null,
        b.keysHandedOver,
        b.pendingCheckouts,
        b.openComplaints ?? null,
        b.notes ?? null,
        b.outgoingStaff.trim(),
        b.incomingStaff?.trim() ?? null,
      ],
    );
    return reply.send({ ok: true, id: rows[0]?.id });
  });

  app.post("/v1/ops/shift-handovers/:id/review", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const { id } = req.params as { id: string };
    await queryParams(
      `UPDATE v2.shift_handovers
       SET hod_reviewed_by = $3, hod_reviewed_at = now()
       WHERE id = $1::uuid AND property_id = $2::uuid`,
      [id, auth.session.propertyId, auth.session.staffName ?? "HOD"],
    );
    return reply.send({ ok: true });
  });

  // ---- PHASE 3: Nightly Bar Bottle Audit ----
  app.get("/v1/ops/bar-audits", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const rows = await queryParams(
      `SELECT id::text, audit_date::text, item_name, sku_code, bottle_ml, expected_ml,
              physical_ml, variance_ml, audited_by, notes, created_at
       FROM v2.bar_bottle_audits
       WHERE property_id = $1::uuid
       ORDER BY audit_date DESC, created_at DESC
       LIMIT 100`,
      [auth.session.propertyId],
    );
    return reply.send({ ok: true, audits: rows });
  });

  app.post("/v1/ops/bar-audits", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const parsed = barAuditBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Invalid bar audit payload", issues: parsed.error.issues });
    }
    const b = parsed.data;
    const varianceMl = b.physicalMl - b.expectedMl;
    const rows = await queryParams<{ id: string }>(
      `INSERT INTO v2.bar_bottle_audits
         (property_id, audit_date, item_name, sku_code, bottle_ml, expected_ml, physical_ml, variance_ml, audited_by, notes)
       VALUES ($1::uuid, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id::text AS id`,
      [
        auth.session.propertyId,
        b.auditDate ?? null,
        b.itemName.trim(),
        b.skuCode ?? null,
        b.bottleMl,
        b.expectedMl,
        b.physicalMl,
        varianceMl,
        auth.session.staffName ?? "staff",
        b.notes ?? null,
      ],
    );
    return reply.send({ ok: true, id: rows[0]?.id, varianceMl });
  });

  // ---- PHASE 4: 3-Strike Disciplinary Log ----
  app.get("/v1/ops/discipline", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const rows = await queryParams(
      `SELECT id::text, staff_id::text, staff_name, department, strike_level,
              incident_date::text, reason, acknowledged, issued_by, created_at
       FROM v2.disciplinary_logs
       WHERE property_id = $1::uuid
       ORDER BY incident_date DESC, created_at DESC
       LIMIT 100`,
      [auth.session.propertyId],
    );
    return reply.send({ ok: true, logs: rows });
  });

  app.post("/v1/ops/discipline", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const parsed = disciplineBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Invalid discipline payload", issues: parsed.error.issues });
    }
    const b = parsed.data;
    const rows = await queryParams<{ id: string }>(
      `INSERT INTO v2.disciplinary_logs
         (property_id, staff_id, staff_name, department, strike_level, incident_date, reason, acknowledged, issued_by)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, COALESCE($6::date, CURRENT_DATE), $7, $8, $9)
       RETURNING id::text AS id`,
      [
        auth.session.propertyId,
        b.staffId ?? null,
        b.staffName.trim(),
        b.department.trim(),
        b.strikeLevel,
        b.incidentDate ?? null,
        b.reason.trim(),
        b.acknowledged,
        auth.session.staffName ?? "HOD",
      ],
    );
    return reply.send({ ok: true, id: rows[0]?.id });
  });

  // ---- PHASE 4: Multi-Property Owner Rollup ----
  app.get("/v1/ops/multi-property-rollup", async (req, reply) => {
    const auth = requireSession(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const orgId = auth.session.organizationId;
    if (!orgId) {
      return reply.send({ ok: true, properties: [] });
    }
    const rows = await queryParams(
      `SELECT p.id::text, p.slug, p.name, p.current_business_date::text,
              (SELECT count(*)::int FROM v2.rooms r WHERE r.property_id = p.id) AS total_rooms,
              (SELECT count(*)::int FROM v2.menu_items m WHERE m.property_id = p.id AND m.active) AS menu_count,
              (SELECT count(*)::int FROM v2.agents a WHERE a.property_id = p.id) AS agent_count,
              (SELECT count(*)::int FROM v2.staff s WHERE s.property_id = p.id AND s.active) AS staff_count,
              (SELECT count(*)::int FROM v2.bookings b WHERE b.property_id = p.id AND b.status = 'checked_in') AS in_house,
              (SELECT COALESCE(SUM(pay.amount),0)::numeric(14,2) FROM v2.payments pay WHERE pay.property_id = p.id AND pay.created_at >= date_trunc('month', CURRENT_DATE)) AS month_payments
       FROM v2.properties p
       WHERE p.organization_id = $1::uuid
       ORDER BY p.name ASC`,
      [orgId],
    );
    return reply.send({ ok: true, properties: rows });
  });
}

/**
 * Central Owner Command Dashboard API — 100% org-isolated (`session.organizationId`).
 * Every endpoint supports `propertyId=all` (consolidated across all hotels in the
 * owner's organization) or a single `propertyId` owned by that organization.
 */
import type { FastifyInstance } from "fastify";
import { queryParams, requireDb } from "@hos-v2/db";
import { isOwnerDeskRole } from "@hos-v2/domain";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";

function guardOwner(req: { headers: { authorization?: string } }) {
  const gate = requireDb();
  if (!gate.ok) return { ok: false as const, code: 503, error: "DATABASE_REQUIRED" };
  const token = bearerToken(req.headers.authorization);
  const session = token ? verifyDeskToken(token) : null;
  if (!session) return { ok: false as const, code: 401, error: "Sign in required" };
  const ownerPin = session.role === "staff" && isOwnerDeskRole(session.deskRole);
  if (!ownerPin && session.role !== "super_admin") {
    return { ok: false as const, code: 403, error: "Owner PIN required" };
  }
  if (!session.organizationId) {
    return { ok: false as const, code: 403, error: "Organization scope required" };
  }
  return { ok: true as const, session, orgId: session.organizationId };
}

function propFilter(raw: string | undefined): string | null {
  if (!raw || raw === "all") return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)
    ? raw
    : null;
}

export async function registerOwnerDashboardRoutes(app: FastifyInstance) {
  // ---- 1. Overview (KPI strip + Multi-Property table + Attention Feed) ----
  app.get("/v1/owner/overview", async (req, reply) => {
    const auth = guardOwner(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const q = (req.query as { propertyId?: string }) || {};
    const pid = propFilter(q.propertyId);

    const properties = await queryParams<{
      id: string;
      slug: string;
      name: string;
      total_rooms: number;
      in_house: number;
      arrivals_today: number;
      departures_today: number;
      month_payments: string;
      month_payables: string;
      open_utilities: string;
      active_staff: number;
      menu_count: number;
      agent_count: number;
      open_strikes: number;
    }>(
      `SELECT p.id::text, p.slug, p.name,
              (SELECT count(*)::int FROM v2.rooms r WHERE r.property_id = p.id) AS total_rooms,
              (SELECT count(*)::int FROM v2.bookings b WHERE b.property_id = p.id AND b.status = 'checked_in') AS in_house,
              (SELECT count(*)::int FROM v2.bookings b WHERE b.property_id = p.id AND b.check_in = CURRENT_DATE AND b.status <> 'cancelled') AS arrivals_today,
              (SELECT count(*)::int FROM v2.bookings b WHERE b.property_id = p.id AND b.check_out = CURRENT_DATE AND b.status <> 'cancelled') AS departures_today,
              (SELECT COALESCE(SUM(pay.amount),0)::numeric(14,2)::text FROM v2.payments pay WHERE pay.property_id = p.id AND pay.created_at >= date_trunc('month', CURRENT_DATE)) AS month_payments,
              (SELECT COALESCE(SUM(pb.grand_total_btn),0)::numeric(14,2)::text FROM v2.procurement_bills pb WHERE pb.property_id = p.id AND pb.bill_date >= date_trunc('month', CURRENT_DATE)::date) AS month_payables,
              (SELECT COALESCE(SUM(ub.amount_btn),0)::numeric(14,2)::text FROM v2.utility_bills ub WHERE ub.property_id = p.id AND ub.status = 'open') AS open_utilities,
              (SELECT count(*)::int FROM v2.staff s WHERE s.property_id = p.id AND s.active) AS active_staff,
              (SELECT count(*)::int FROM v2.menu_items m WHERE m.property_id = p.id AND m.active) AS menu_count,
              (SELECT count(*)::int FROM v2.agents a WHERE a.property_id = p.id) AS agent_count,
              (SELECT count(*)::int FROM v2.disciplinary_logs d WHERE d.property_id = p.id AND d.incident_date >= CURRENT_DATE - 30) AS open_strikes
       FROM v2.properties p
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY p.name ASC`,
      [auth.orgId, pid],
    );

    const kpis = properties.reduce(
      (acc, p) => {
        acc.totalRooms += p.total_rooms;
        acc.inHouse += p.in_house;
        acc.arrivalsToday += p.arrivals_today;
        acc.departuresToday += p.departures_today;
        acc.monthPayments += Number(p.month_payments || 0);
        acc.monthPayables += Number(p.month_payables || 0);
        acc.openUtilities += Number(p.open_utilities || 0);
        acc.activeStaff += p.active_staff;
        acc.openStrikes += p.open_strikes;
        return acc;
      },
      {
        totalRooms: 0,
        inHouse: 0,
        arrivalsToday: 0,
        departuresToday: 0,
        monthPayments: 0,
        monthPayables: 0,
        openUtilities: 0,
        activeStaff: 0,
        openStrikes: 0,
      },
    );

    const barVariances = await queryParams(
      `SELECT l.property_id::text, p.name AS property_name,
              (c.accepted_at AT TIME ZONE 'Asia/Thimphu')::date::text AS audit_date,
              s.name AS item_name, l.expected_ml, l.counted_ml AS physical_ml, l.variance_ml,
              l.variance_nu, so.display_name AS outgoing_staff
       FROM v2.bar_count_lines l
       JOIN v2.bar_counts c ON c.id = l.count_id AND c.property_id = l.property_id
       JOIN v2.inventory_skus s ON s.id = l.sku_id AND s.property_id = l.property_id
       JOIN v2.properties p ON p.id = l.property_id
       LEFT JOIN v2.staff so ON so.id = c.outgoing_staff_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
         AND c.status = 'accepted' AND c.kind = 'shift'
         AND ((s.base_uom = 'ml' AND l.variance_ml < -50) OR (s.base_uom <> 'ml' AND l.variance_ml <= -1))
       ORDER BY c.accepted_at DESC, l.variance_nu ASC
       LIMIT 10`,
      [auth.orgId, pid],
    );

    const handoversMissedReview = await queryParams(
      `SELECT h.id::text, p.name AS property_name, h.business_date::text, h.window_code,
              h.cash_counted, h.expected_cash, h.outgoing_staff
       FROM v2.shift_handovers h
       JOIN v2.properties p ON p.id = h.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
         AND h.hod_reviewed_at IS NULL
       ORDER BY h.business_date DESC
       LIMIT 10`,
      [auth.orgId, pid],
    );

    return reply.send({
      ok: true,
      organizationId: auth.orgId,
      kpis: {
        ...kpis,
        occupancyPct: kpis.totalRooms > 0 ? Math.round((kpis.inHouse / kpis.totalRooms) * 1000) / 10 : 0,
        netCashMonth: kpis.monthPayments - kpis.monthPayables,
      },
      properties,
      alerts: {
        barVariances,
        handoversPendingReview: handoversMissedReview,
      },
    });
  });

  // ---- 2. Bookings & Occupancy ----
  app.get("/v1/owner/bookings", async (req, reply) => {
    const auth = guardOwner(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const q = (req.query as { propertyId?: string; status?: string }) || {};
    const pid = propFilter(q.propertyId);
    const status = q.status && q.status !== "all" ? q.status : null;

    const bookings = await queryParams(
      `SELECT b.id::text, b.code, p.name AS property_name, b.property_id::text,
              b.status, b.check_in::text, b.check_out::text,
              (b.check_out - b.check_in)::int AS nights,
              COALESCE(g.full_name, 'Guest') AS guest_name,
              COALESCE(a.name, 'Direct / Walk-in') AS agent_name,
              COALESCE(a.code, 'WIG') AS agent_code
       FROM v2.bookings b
       JOIN v2.properties p ON p.id = b.property_id
       LEFT JOIN v2.guests g ON g.id = b.guest_id
       LEFT JOIN v2.agents a ON a.id = b.agent_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
         AND ($3::text IS NULL OR b.status = $3)
       ORDER BY b.check_in DESC
       LIMIT 200`,
      [auth.orgId, pid, status],
    );

    const topAgents = await queryParams(
      `SELECT a.name, a.code, a.phone, a.email, a.website,
              count(b.id)::int AS bookings_count
       FROM v2.agents a
       JOIN v2.properties p ON p.id = a.property_id
       LEFT JOIN v2.bookings b ON b.agent_id = a.id AND b.status <> 'cancelled'
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       GROUP BY a.id, a.name, a.code, a.phone, a.email, a.website
       ORDER BY bookings_count DESC, a.name ASC
       LIMIT 40`,
      [auth.orgId, pid],
    );

    return reply.send({ ok: true, bookings, topAgents });
  });

  // ---- 3. Receivables (Open Folios, Channels, Bulk TA Settlements) ----
  app.get("/v1/owner/receivables", async (req, reply) => {
    const auth = guardOwner(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const q = (req.query as { propertyId?: string }) || {};
    const pid = propFilter(q.propertyId);

    const byMethod = await queryParams(
      `SELECT pay.method, count(*)::int AS txns,
              COALESCE(SUM(pay.amount),0)::numeric(14,2) AS total_btn
       FROM v2.payments pay
       JOIN v2.properties p ON p.id = pay.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       GROUP BY pay.method
       ORDER BY total_btn DESC`,
      [auth.orgId, pid],
    );

    const openFolios = await queryParams(
      `SELECT f.id::text, p.name AS property_name, f.payer_type, f.status, f.currency,
              b.code AS booking_code, b.check_in::text, b.check_out::text,
              COALESCE(a.name, g.full_name, 'Guest') AS party_name,
              COALESCE((SELECT SUM(pay.amount) FROM v2.payments pay WHERE pay.folio_id = f.id), 0)::numeric(14,2) AS paid_btn
       FROM v2.folios f
       JOIN v2.properties p ON p.id = f.property_id
       JOIN v2.bookings b ON b.id = f.booking_id
       LEFT JOIN v2.agents a ON a.id = f.agent_id
       LEFT JOIN v2.guests g ON g.id = f.guest_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
         AND f.status = 'open'
       ORDER BY b.check_out ASC
       LIMIT 150`,
      [auth.orgId, pid],
    );

    const bulkSettlements = await queryParams(
      `SELECT s.id::text, p.name AS property_name, s.agent_name, s.channel, s.reference_no,
              s.gross_amount, s.tds_amount, s.net_received, s.received_date::text, s.notes
       FROM v2.ta_bulk_settlements s
       JOIN v2.properties p ON p.id = s.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY s.received_date DESC
       LIMIT 100`,
      [auth.orgId, pid],
    );

    return reply.send({ ok: true, byMethod, openFolios, bulkSettlements });
  });

  // ---- 4. Payables & OpEx (Vendor Bills, Utilities, Category Split) ----
  app.get("/v1/owner/payables", async (req, reply) => {
    const auth = guardOwner(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const q = (req.query as { propertyId?: string }) || {};
    const pid = propFilter(q.propertyId);

    const byCategory = await queryParams(
      `SELECT pb.category, count(*)::int AS bills_count,
              COALESCE(SUM(pb.grand_total_btn),0)::numeric(14,2) AS total_btn
       FROM v2.procurement_bills pb
       JOIN v2.properties p ON p.id = pb.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       GROUP BY pb.category
       ORDER BY total_btn DESC`,
      [auth.orgId, pid],
    );

    const vendorBills = await queryParams(
      `SELECT pb.id::text, p.name AS property_name, pb.bill_no, pb.bill_date::text,
              pb.supplier_name, pb.category, pb.grand_total_btn, pb.payment_mode, pb.status
       FROM v2.procurement_bills pb
       JOIN v2.properties p ON p.id = pb.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY pb.bill_date DESC
       LIMIT 120`,
      [auth.orgId, pid],
    );

    const utilityBills = await queryParams(
      `SELECT ub.id::text, p.name AS property_name, ub.bill_no, ub.period_start::text, ub.period_end::text,
              ub.units, ub.amount_btn, ub.due_date::text, ub.status
       FROM v2.utility_bills ub
       JOIN v2.properties p ON p.id = ub.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY ub.period_end DESC
       LIMIT 100`,
      [auth.orgId, pid],
    );

    return reply.send({ ok: true, byCategory, vendorBills, utilityBills });
  });

  // ---- 5. Staff, Payroll & Discipline ----
  app.get("/v1/owner/staff", async (req, reply) => {
    const auth = guardOwner(req);
    if (!auth.ok) return reply.code(auth.code).send({ ok: false, error: auth.error });
    const q = (req.query as { propertyId?: string }) || {};
    const pid = propFilter(q.propertyId);

    const staff = await queryParams(
      `SELECT s.id::text, p.name AS property_name, s.display_name, s.role, s.desk_role,
              s.employee_code, s.tip_points, s.active, s.can_login
       FROM v2.staff s
       JOIN v2.properties p ON p.id = s.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY p.name ASC, s.role ASC, s.display_name ASC`,
      [auth.orgId, pid],
    );

    const salarySlips = await queryParams(
      `SELECT ss.id::text, p.name AS property_name, s.display_name AS staff_name,
              ss.period_ym, ss.basic_btn, ss.allowances_btn, ss.tip_share_btn, ss.net_pay_btn, ss.status
       FROM v2.salary_slips ss
       JOIN v2.properties p ON p.id = ss.property_id
       JOIN v2.staff s ON s.id = ss.staff_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY ss.period_ym DESC, s.display_name ASC
       LIMIT 150`,
      [auth.orgId, pid],
    );

    const discipline = await queryParams(
      `SELECT d.id::text, p.name AS property_name, d.staff_name, d.department,
              d.strike_level, d.incident_date::text, d.reason, d.acknowledged, d.issued_by
       FROM v2.disciplinary_logs d
       JOIN v2.properties p ON p.id = d.property_id
       WHERE p.organization_id = $1::uuid
         AND ($2::uuid IS NULL OR p.id = $2::uuid)
       ORDER BY d.incident_date DESC
       LIMIT 100`,
      [auth.orgId, pid],
    );

    return reply.send({ ok: true, staff, salarySlips, discipline });
  });
}

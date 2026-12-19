import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { queryParams, requireDb, withSqlTransaction } from "@hos-v2/db";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { hashPin } from "./auth-pin.js";

const ADMIN_ROLES = new Set(["super_admin"]);

const bypassSchema = z.object({
  propertyId: z.string().uuid(),
});

const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  ownerEmail: z.string().trim().email(),
  ownerName: z.string().trim().min(1).max(80),
  ownerPin: z.string().regex(/^\d{4,8}$/),
  tier: z.enum(["standard", "pro", "enterprise"]).default("standard"),
  mrrBtn: z.number().nonnegative().default(0),
});

const subscriptionSchema = z.object({
  tier: z.enum(["standard", "pro", "enterprise"]),
  status: z.enum(["trial", "active", "past_due", "suspended", "cancelled"]),
  mrrBtn: z.number().nonnegative(),
  billingCycle: z.enum(["monthly", "annual"]).default("monthly"),
  paidThrough: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  graceUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

/**
 * SuperAdmin routes (`/v1/superadmin/tenants`, `/v1/superadmin/tenants/:propertyId/subscription`,
 * `/v1/superadmin/bypass-token`).
 * Requires authenticated platform JWT with `super_admin` role strictly (never hotel owner/gm).
 */
export async function registerSuperadminRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/superadmin/tenants", async (req, reply) => {
    const claims = verifyDeskToken(bearerToken(req.headers.authorization));
    if (!claims) {
      return reply.code(401).send({ ok: false, error: "Authentication required" });
    }
    if (!ADMIN_ROLES.has(claims.role)) {
      return reply.code(403).send({ ok: false, error: "SuperAdmin role required" });
    }

    const dbGate = requireDb();
    if (!dbGate.ok) {
      return reply.code(503).send({ ok: false, error: dbGate.error });
    }

    let rows: Array<{
      id: string;
      name: string;
      slug: string;
      tier?: string | null;
      status?: string | null;
      mrr_btn?: string | number | null;
      paid_through?: string | null;
      grace_until?: string | null;
    }>;
    try {
      rows = await queryParams(
        `SELECT p.id, p.name, p.slug,
                s.tier, s.status, s.mrr_btn,
                s.paid_through::text AS paid_through,
                s.grace_until::text AS grace_until
         FROM v2.properties p
         LEFT JOIN v2.tenant_subscriptions s ON s.property_id = p.id
         ORDER BY p.name ASC
         LIMIT 200`,
      );
    } catch {
      /* Fallback if migration 0026_ops_platform_control_plane.sql is not yet applied. */
      rows = await queryParams(
        `SELECT id, name, slug FROM v2.properties ORDER BY name ASC LIMIT 200`,
      );
    }

    const tenants = rows.map((r) => ({
      propertyId: r.id,
      name: r.name,
      slug: r.slug,
      tier: r.tier ?? "standard",
      status: r.status ?? "trial",
      mrrBtn: Number(r.mrr_btn ?? 0),
      paidThrough: r.paid_through ?? null,
      graceUntil: r.grace_until ?? null,
    }));

    return { ok: true, tenants };
  });

  app.post("/v1/superadmin/tenants", async (req, reply) => {
    const claims = verifyDeskToken(bearerToken(req.headers.authorization));
    if (!claims) {
      return reply.code(401).send({ ok: false, error: "Authentication required" });
    }
    if (!ADMIN_ROLES.has(claims.role)) {
      return reply.code(403).send({ ok: false, error: "SuperAdmin role required" });
    }
    const dbGate = requireDb();
    if (!dbGate.ok) {
      return reply.code(503).send({ ok: false, error: dbGate.error });
    }
    const parsed = createTenantSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid tenant payload",
      });
    }
    const d = parsed.data;
    const existing = await queryParams<{ id: string }>(
      `SELECT id FROM v2.properties WHERE slug = $1 LIMIT 1`,
      [d.slug],
    );
    if (existing[0]) {
      return reply.code(409).send({
        ok: false,
        error: "PROPERTY_SLUG_EXISTS",
        propertyId: existing[0].id,
      });
    }

    const orgId = crypto.randomUUID();
    const propertyId = crypto.randomUUID();
    const staffId = crypto.randomUUID();
    const authUserId = crypto.randomUUID();
    const year = new Date().getUTCFullYear();
    const pinHash = hashPin(d.ownerPin);

    try {
    await withSqlTransaction(async (tx) => {
      await tx(`INSERT INTO v2.organizations (id, name) VALUES ($1::uuid, $2)`, [orgId, d.name]);
      await tx(
        `INSERT INTO v2.properties
           (id, organization_id, name, slug, sc_rate, gst_rate, gst_enabled, current_business_date)
         VALUES ($1::uuid, $2::uuid, $3, $4, 0.10, 0.05, true, (now() AT TIME ZONE 'Asia/Thimphu')::date)`,
        [propertyId, orgId, d.name, d.slug],
      );
      for (const kind of ["INV", "RCP", "CRN", "POS", "KOT", "BKG"]) {
        await tx(
          `INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
           VALUES ($1::uuid, $2, $3, 0)
           ON CONFLICT (property_id, kind, year) DO NOTHING`,
          [propertyId, kind, year],
        );
      }
      await tx(
        `INSERT INTO v2.org_members (organization_id, auth_user_id, email, role)
         VALUES ($1::uuid, $2::uuid, $3, 'owner')
         ON CONFLICT (organization_id, email) DO NOTHING`,
        [orgId, authUserId, d.ownerEmail.toLowerCase()],
      );
      await tx(
        `INSERT INTO v2.staff
           (id, property_id, display_name, role, desk_role, employee_code, home_route, pin_hash, pin_reset_required, can_login, active)
         VALUES ($1::uuid, $2::uuid, $3, 'owner', 'gm', 'ADMIN-01', '/desk', $4, true, true, true)`,
        [staffId, propertyId, d.ownerName, pinHash],
      );
      await tx(
        `INSERT INTO v2.tenant_subscriptions (property_id, tier, status, mrr_btn)
         VALUES ($1::uuid, $2, 'trial', $3)
         ON CONFLICT (property_id) DO NOTHING`,
        [propertyId, d.tier, d.mrrBtn],
      );
      await tx(
        `INSERT INTO v2.pos_outlets (property_id, code, name, outlet_type)
         VALUES ($1::uuid, 'MAIN', $2, 'restaurant')
         ON CONFLICT (property_id, code) DO NOTHING`,
        [propertyId, `${d.name} Restaurant`],
      );
    });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      req.log.error({ err: msg, slug: d.slug }, "superadmin.createTenant failed");
      return reply.code(500).send({ ok: false, error: "TENANT_PROVISION_FAILED", message: msg });
    }

    return {
      ok: true,
      organizationId: orgId,
      propertyId,
      staffId,
      slug: d.slug,
      name: d.name,
    };
  });

  app.post<{ Params: { propertyId: string }; Body: unknown }>(
    "/v1/superadmin/tenants/:propertyId/subscription",
    async (req, reply) => {
      const claims = verifyDeskToken(bearerToken(req.headers.authorization));
      if (!claims) {
        return reply.code(401).send({ ok: false, error: "Authentication required" });
      }
      if (!ADMIN_ROLES.has(claims.role)) {
        return reply.code(403).send({ ok: false, error: "SuperAdmin role required" });
      }
      const dbGate = requireDb();
      if (!dbGate.ok) {
        return reply.code(503).send({ ok: false, error: dbGate.error });
      }
      if (!z.string().uuid().safeParse(req.params.propertyId).success) {
        return reply.code(400).send({ ok: false, error: "Valid propertyId UUID required" });
      }
      const parsed = subscriptionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? "Invalid subscription" });
      }
      const d = parsed.data;
      await queryParams(
        `INSERT INTO v2.tenant_subscriptions
           (property_id, tier, status, mrr_btn, billing_cycle, paid_through, grace_until, notes, updated_at)
         VALUES ($1::uuid, $2, $3, $4, $5, $6::date, $7::date, $8, now())
         ON CONFLICT (property_id) DO UPDATE SET
           tier = EXCLUDED.tier,
           status = EXCLUDED.status,
           mrr_btn = EXCLUDED.mrr_btn,
           billing_cycle = EXCLUDED.billing_cycle,
           paid_through = EXCLUDED.paid_through,
           grace_until = EXCLUDED.grace_until,
           notes = EXCLUDED.notes,
           updated_at = now()`,
        [
          req.params.propertyId,
          d.tier,
          d.status,
          d.mrrBtn,
          d.billingCycle,
          d.paidThrough ?? null,
          d.graceUntil ?? null,
          d.notes ?? null,
        ],
      );
      return { ok: true, propertyId: req.params.propertyId, subscription: d };
    },
  );

  app.post<{ Body: unknown }>("/v1/superadmin/bypass-token", async (req, reply) => {
    const claims = verifyDeskToken(bearerToken(req.headers.authorization));
    if (!claims) {
      return reply.code(401).send({ ok: false, error: "Authentication required" });
    }
    if (!ADMIN_ROLES.has(claims.role)) {
      return reply.code(403).send({ ok: false, error: "SuperAdmin role required" });
    }

    const parsed = bypassSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: "Valid propertyId UUID required" });
    }

    return reply.code(501).send({
      ok: false,
      error: "SUPPORT_BYPASS_NOT_ENABLED",
      message: "Audited support bypass tokens require platform_staff/support_sessions persistence.",
    });
  });
}

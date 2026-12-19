import { getDb, queryParams, withSqlTransaction } from "@hos-v2/db";
import { permission } from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { registerCommand } from "./registry.js";

registerCommand("purchases.receiveGrn", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      poId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("purchases", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return {
    ok: false,
    error: "purchases.receiveGrn is not yet implemented — use procurement.postCashBill or stock receive.",
    code: "NOT_IMPLEMENTED",
  };
});

registerCommand("purchases.approveBill", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      billId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("purchases", "bills")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return {
    ok: false,
    error: "purchases.approveBill is not yet implemented.",
    code: "NOT_IMPLEMENTED",
  };
});

registerCommand("staff_portal.clockIn", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      staffId: z.string().uuid(),
      punchType: z.enum(["in", "out"]).default("in"),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const nowIso = new Date().toISOString();
  const db = getDb();
  if (db) {
    try {
      const punchTypeInt = input.punchType === "out" ? 1 : 0;
      const staffRows = await queryParams<{ employee_code: string | null }>(
        `SELECT employee_code FROM v2.staff WHERE id = $1::uuid AND property_id = $2::uuid LIMIT 1`,
        [input.staffId, input.propertyId],
      );
      const empCode = staffRows[0]?.employee_code || input.staffId.slice(0, 12);
      await queryParams(
        `INSERT INTO v2.attendance_punches (property_id, device_sn, employee_code, staff_id, punched_at, punch_type, verify_mode, raw_line)
         VALUES ($1::uuid, 'staff-portal', $2, $3::uuid, $4::timestamptz, $5, 1, $6)
         ON CONFLICT (property_id, device_sn, raw_line) DO NOTHING`,
        [input.propertyId, empCode, input.staffId, nowIso, punchTypeInt, `portal:${input.idempotencyKey}`],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `CLOCK_IN_PERSIST_FAILED: ${msg}`, code: "PERSIST" };
    }
  }
  ctx.emit({
    type: "staff.clocked_in",
    aggregateType: "staff",
    aggregateId: input.staffId,
    payload: { punchType: input.punchType, at: nowIso },
  });
  return { ok: true, data: { staffId: input.staffId, punchType: input.punchType, at: nowIso } };
});

registerCommand("owner.dashboardSnapshot", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("owner", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return {
    ok: true,
    data: {
      occupancy: null,
      revenueToday: null,
      note: "Live tiles subscribe to money/booking events — no demo numbers",
    },
  };
});

registerCommand("loyalty.enrol", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      guestId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("loyalty", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  return {
    ok: false,
    error: "loyalty.enrol is not yet implemented.",
    code: "NOT_IMPLEMENTED",
  };
});

registerCommand("superadmin.createTenant", async (raw, ctx) => {
  const input = z
    .object({
      name: z.string().min(2).max(120),
      slug: z
        .string()
        .min(2)
        .max(64)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens"),
      ownerEmail: z.string().email().optional(),
      gstEnabled: z.boolean().default(true),
      scRate: z.number().min(0).max(0.5).default(0.1),
      gstRate: z.number().min(0).max(0.5).default(0.05),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("superadmin", "write"));
  if (denied) return denied;

  const db = getDb();
  if (!db) {
    return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  }

  const orgId = crypto.randomUUID();
  const propertyId = crypto.randomUUID();
  const year = new Date().getUTCFullYear();
  try {
    const existing = await queryParams<{ id: string }>(
      `SELECT id FROM v2.properties WHERE slug = $1 LIMIT 1`,
      [input.slug],
    );
    if (existing.length > 0) {
      return { ok: false, error: `Property slug "${input.slug}" already exists`, code: "CONFLICT" };
    }
    await withSqlTransaction(async (tx) => {
      await tx(
        `INSERT INTO v2.organizations (id, name, slug) VALUES ($1::uuid, $2, $3)`,
        [orgId, input.name, input.slug],
      );
      await tx(
        `INSERT INTO v2.properties (id, organization_id, name, slug, sc_rate, gst_rate, gst_enabled, current_business_date)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, (now() AT TIME ZONE 'Asia/Thimphu')::date)`,
        [propertyId, orgId, input.name, input.slug, input.scRate, input.gstRate, input.gstEnabled],
      );
      for (const kind of ["INV", "RCP", "CRN", "POS", "KOT", "BKG"]) {
        await tx(
          `INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
           VALUES ($1::uuid, $2, $3, 0)
           ON CONFLICT DO NOTHING`,
          [propertyId, kind, year],
        );
      }
      if (input.ownerEmail) {
        await tx(
          `INSERT INTO v2.org_members (organization_id, email, role)
           VALUES ($1::uuid, $2, 'owner')
           ON CONFLICT DO NOTHING`,
          [orgId, input.ownerEmail.trim().toLowerCase()],
        );
      }
      /* Default restaurant outlet when 0024_pos_stock_print_jobs.sql is applied */
      await tx(`SAVEPOINT sp_default_outlet`);
      try {
        await tx(
          `INSERT INTO v2.pos_outlets (property_id, code, name, outlet_type, sc_rate, gst_rate)
           VALUES ($1::uuid, 'MAIN', 'Main Restaurant', 'restaurant', $2, $3)
           ON CONFLICT DO NOTHING`,
          [propertyId, input.scRate, input.gstRate],
        );
        await tx(`RELEASE SAVEPOINT sp_default_outlet`);
      } catch {
        await tx(`ROLLBACK TO SAVEPOINT sp_default_outlet`);
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `TENANT_PROVISION_FAILED: ${msg}`, code: "PERSIST" };
  }

  ctx.audit({
    action: "superadmin.createTenant",
    entityType: "property",
    entityId: propertyId,
    after: { organizationId: orgId, propertyId, slug: input.slug, name: input.name },
  });
  ctx.emit({
    type: "licence.changed",
    aggregateType: "tenant",
    aggregateId: orgId,
    payload: { slug: input.slug, propertyId },
  });
  return { ok: true, data: { organizationId: orgId, propertyId, slug: input.slug } };
});

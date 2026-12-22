/**
 * Local Playwright / UAT only — HMAC hotel + staff tokens for DEMO property.
 * Gated by ALLOW_E2E_DEMO_AUTH=1. Never enable on Coolify production.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { queryParams, withSqlTransaction } from "@hos-v2/db";
import { issueDeskToken } from "../platform/desk-token.js";

const E2E_PLATFORM_EMAIL = "e2e-platform@hotelos.invalid";
/** Registry fixtures created by Playwright carry this display-name prefix. */
export const E2E_REGISTRY_PREFIX = "E2E-REG-";

const DEMO_STAFF = {
  karma: {
    staffId: "00000000-0000-4000-8000-0000000000aa",
    pin: "1234",
    fullName: "Karma Dorji",
    deskRole: "fo_manager",
    homeRoute: "/desk",
    employeeCode: "E2E-FO",
  },
  ugyen: {
    staffId: "00000000-0000-4000-8000-0000000000ab",
    pin: "4567",
    fullName: "Ugyen Penjor",
    /* gm so night_audit.run is allowed (FO matrix + day-close authority). */
    deskRole: "gm",
    homeRoute: "/night-audit",
    employeeCode: "E2E-NA",
  },
  deki: {
    staffId: "00000000-0000-4000-8000-0000000000ac",
    pin: "2345",
    fullName: "Deki Yangzom",
    deskRole: "cashier",
    homeRoute: "/pos",
    employeeCode: "E2E-POS",
  },
  tenzin: {
    staffId: "00000000-0000-4000-8000-0000000000ad",
    pin: "9999",
    fullName: "Tenzin Norbu",
    deskRole: "gm",
    homeRoute: "/owner",
    employeeCode: "E2E-GM",
  },
} as const;

type StaffKey = keyof typeof DEMO_STAFF;

function e2eEnabled(): boolean {
  const isProd =
    String(process.env.NODE_ENV ?? "").toLowerCase() === "production" ||
    String(process.env.VERCEL_ENV ?? "").toLowerCase() === "production" ||
    String(process.env.HOS_FORCE_PROD_GATES ?? "") === "1";
  if (isProd) return false;
  return String(process.env.ALLOW_E2E_DEMO_AUTH ?? "") === "1";
}

function demoProperty(): { id: string; slug: string; name: string } {
  const id =
    process.env.E2E_DEMO_PROPERTY_ID?.trim() ||
    "c22c44c1-547c-4351-b1ec-608f6590e340";
  const slug = process.env.E2E_DEMO_PROPERTY_SLUG?.trim() || "pelbu-suites-olakha";
  const name =
    process.env.E2E_DEMO_PROPERTY_NAME?.trim() || "Pelbu Suites (seed archive)";
  return { id, slug, name };
}

export function registerAuthE2eDemoRoutes(app: FastifyInstance): void {
  app.post("/v1/auth/e2e/hotel-gate", async (_req, reply) => {
    if (!e2eEnabled()) {
      return reply.code(404).send({ ok: false, error: "Not found" });
    }
    const property = demoProperty();
    const token = issueDeskToken({
      sub: `e2e-owner:${property.id}`,
      role: "owner",
      propertyId: property.id,
      homeRoute: "/pin",
    });
    return {
      ok: true,
      token,
      homeRoute: "/pin",
      property,
    };
  });

  const pinBody = z.object({
    staffKey: z.enum(["karma", "ugyen", "deki", "tenzin"]),
    pin: z.string().regex(/^\d{4,8}$/),
  });

  app.post("/v1/auth/e2e/staff-pin", async (req, reply) => {
    if (!e2eEnabled()) {
      return reply.code(404).send({ ok: false, error: "Not found" });
    }
    const body = pinBody.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ ok: false, error: "Invalid staffKey/pin" });
    }
    const preset = DEMO_STAFF[body.data.staffKey as StaffKey];
    if (preset.pin !== body.data.pin) {
      return reply.code(401).send({ ok: false, error: "Incorrect PIN" });
    }
    const property = demoProperty();
    const token = issueDeskToken({
      sub: preset.staffId,
      role: "staff",
      propertyId: property.id,
      staffId: preset.staffId,
      staffName: preset.fullName,
      deskRole: preset.deskRole,
      employeeCode: preset.employeeCode,
      homeRoute: preset.homeRoute,
    });
    return {
      ok: true,
      token,
      homeRoute: preset.homeRoute,
      staff: {
        id: preset.staffId,
        fullName: preset.fullName,
        deskRole: preset.deskRole,
        employeeCode: preset.employeeCode,
      },
      property,
    };
  });

  app.post("/v1/auth/e2e/platform", async (req, reply) => {
    if (!e2eEnabled()) {
      return reply.code(404).send({ ok: false, error: "Not found" });
    }
    try {
      const rows = await queryParams<{ id: string; display_name: string }>(
        `INSERT INTO v2.platform_staff (email, display_name, role, active)
         VALUES ($1, 'E2E Platform', 'super_admin', true)
         ON CONFLICT (email) DO UPDATE SET active = true, role = 'super_admin'
         RETURNING id::text, display_name`,
        [E2E_PLATFORM_EMAIL],
      );
      const staff = rows[0];
      if (!staff) return reply.code(500).send({ ok: false, error: "E2E platform staff upsert failed" });
      const token = issueDeskToken({
        sub: staff.id,
        role: "super_admin",
        propertyId: "00000000-0000-0000-0000-000000000000",
        staffName: staff.display_name,
        deskRole: "platform_admin",
        homeRoute: "/superadmin",
      });
      return { ok: true, token, staff: { id: staff.id, email: E2E_PLATFORM_EMAIL, displayName: staff.display_name } };
    } catch (err) {
      req.log.error({ err }, "[e2e/platform] failed");
      return reply.code(500).send({ ok: false, error: err instanceof Error ? err.message : "E2E platform failed" });
    }
  });

  /** Removes only Playwright registry fixtures for the e2e property and parks the e2e platform account. */
  app.post("/v1/auth/e2e/registry-cleanup", async (req, reply) => {
    if (!e2eEnabled()) {
      return reply.code(404).send({ ok: false, error: "Not found" });
    }
    const property = demoProperty();
    try {
      const removed = await withSqlTransaction(async (tx) => {
        const ids = (
          await tx<{ id: string }>(
            `SELECT id::text FROM v2.registry_profiles
             WHERE display_name LIKE $1 AND submitted_by_property_id = $2::uuid
               AND created_at > now() - interval '1 day'
             FOR UPDATE`,
            [`${E2E_REGISTRY_PREFIX}%`, property.id],
          )
        ).map((r) => r.id);
        if (ids.length) {
          const like = `${E2E_REGISTRY_PREFIX}%`;
          await tx(
            `DELETE FROM v2.tour_guides WHERE property_id = $1::uuid AND registry_id = ANY($2::uuid[]) AND full_name LIKE $3`,
            [property.id, ids, like],
          );
          await tx(
            `DELETE FROM v2.agents WHERE property_id = $1::uuid AND registry_id = ANY($2::uuid[]) AND name LIKE $3
               AND NOT EXISTS (SELECT 1 FROM v2.bookings b WHERE b.agent_id = v2.agents.id)`,
            [property.id, ids, like],
          );
          await tx(`UPDATE v2.tour_guides SET registry_id = NULL WHERE registry_id = ANY($1::uuid[])`, [ids]);
          await tx(`UPDATE v2.agents SET registry_id = NULL WHERE registry_id = ANY($1::uuid[])`, [ids]);
          await tx(
            `UPDATE v2.fleet_vehicles SET registry_id = NULL, driver_registry_id = NULL
             WHERE registry_id = ANY($1::uuid[]) OR driver_registry_id = ANY($1::uuid[])`,
            [ids],
          );
          await tx(`UPDATE v2.registry_profiles SET photo_file_id = NULL WHERE id = ANY($1::uuid[])`, [ids]);
          await tx(`DELETE FROM v2.registry_files WHERE profile_id = ANY($1::uuid[])`, [ids]);
          await tx(`DELETE FROM v2.registry_events WHERE profile_id = ANY($1::uuid[])`, [ids]);
          await tx(`DELETE FROM v2.registry_profiles WHERE id = ANY($1::uuid[])`, [ids]);
        }
        await tx(`UPDATE v2.platform_staff SET active = false WHERE email = $1`, [E2E_PLATFORM_EMAIL]);
        return ids.length;
      });
      return { ok: true, removed };
    } catch (err) {
      req.log.error({ err }, "[e2e/registry-cleanup] failed");
      return reply.code(500).send({ ok: false, error: err instanceof Error ? err.message : "Cleanup failed" });
    }
  });
}

/**
 * Desk PIN Gateway — staff list + unlock / first-login PIN set.
 * Staff are property-scoped; owner uses org_members email (separate path).
 */
import type { FastifyInstance } from "fastify";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getDb, queryParams, requireDb } from "@hos-v2/db";
import { isOwnerDeskRole, resolveDeskHomeRoute } from "@hos-v2/domain";
import { bearerToken, issueDeskToken, verifyDeskToken } from "../platform/desk-token.js";

const PIN_PREFIX = "scrypt$";
const uuidSchema = z.string().uuid();

export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, 32).toString("hex");
  return `${PIN_PREFIX}${salt}$${hash}`;
}

export function verifyPin(pin: string, stored: string | null | undefined): boolean {
  if (!stored || !stored.startsWith(PIN_PREFIX)) return false;
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  const salt = parts[1]!;
  const expected = parts[2]!;
  const actual = scryptSync(pin, salt, 32).toString("hex");
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
  } catch {
    return false;
  }
}

function homeRouteForStaff(input: {
  deskRole: string | null | undefined;
  homeRoute: string | null | undefined;
  employeeCode: string | null | undefined;
}): string {
  return resolveDeskHomeRoute({
    deskRole: input.deskRole,
    homeRoute: input.homeRoute,
    employeeCode: input.employeeCode,
  });
}

function assertDb() {
  const gate = requireDb();
  if (!gate.ok) {
    throw Object.assign(new Error("DATABASE_REQUIRED"), { statusCode: 503 });
  }
}

const MANAGER_ROLE_RE = /(manager|gm|owner|admin|super_admin|fo_lead|ops_lead)/i;

/**
 * Server-side manager override PIN check using scrypt against v2.staff.
 * Fails closed whenever DATABASE_URL is unset in production.
 */
export async function verifyManagerPinForProperty(
  propertyId: string,
  pin: string | undefined | null,
): Promise<{ ok: true; staffId: string; name: string } | { ok: false; error: string }> {
  const trimmed = String(pin ?? "").trim();
  if (!/^\d{4,8}$/.test(trimmed)) {
    return { ok: false, error: "Manager PIN must be 4–8 digits" };
  }
  const db = getDb();
  if (!db) {
    const isProd = String(process.env.NODE_ENV ?? "").toLowerCase() === "production";
    const devPin = process.env.DEV_MANAGER_PIN?.trim();
    if (!isProd && devPin && trimmed === devPin) {
      return { ok: true, staffId: "00000000-0000-4000-8000-0000000000aa", name: "Dev Manager" };
    }
    return { ok: false, error: "Manager PIN verification requires database connection" };
  }
  const rows = await queryParams<StaffRow>(
    `SELECT id, property_id, display_name, role, desk_role, employee_code, home_route,
            pin_hash, pin_reset_required, can_login, active
     FROM v2.staff
     WHERE property_id = $1::uuid
       AND active = true
       AND can_login = true
       AND pin_hash IS NOT NULL
       AND pin_reset_required = false`,
    [propertyId],
  );
  for (const row of rows) {
    const roleLabel = `${row.desk_role ?? ""} ${row.role ?? ""}`;
    if (!MANAGER_ROLE_RE.test(roleLabel)) continue;
    if (verifyPin(trimmed, row.pin_hash)) {
      return { ok: true, staffId: row.id, name: row.display_name };
    }
  }
  return { ok: false, error: "Invalid manager PIN" };
}

/** Verify one named staff member's own PIN (signatures such as bar shift handover). */
export async function verifyStaffPinForProperty(
  propertyId: string,
  staffId: string,
  pin: string | undefined | null,
): Promise<{ ok: true; staffId: string; name: string } | { ok: false; error: string }> {
  const trimmed = String(pin ?? "").trim();
  if (!/^\d{4,8}$/.test(trimmed)) return { ok: false, error: "PIN must be 4–8 digits" };
  if (!uuidSchema.safeParse(staffId).success) return { ok: false, error: "Pick a staff member" };
  if (!getDb()) return { ok: false, error: "PIN verification requires database connection" };
  const rows = await queryParams<{ id: string; display_name: string; pin_hash: string | null }>(
    `SELECT id::text, display_name, pin_hash
       FROM v2.staff
      WHERE id = $1::uuid AND property_id = $2::uuid AND active = true AND pin_hash IS NOT NULL`,
    [staffId, propertyId],
  );
  const row = rows[0];
  if (!row || !verifyPin(trimmed, row.pin_hash)) return { ok: false, error: "PIN does not match that staff member" };
  return { ok: true, staffId: row.id, name: row.display_name };
}

type PropertyRow = { id: string; slug: string; name: string; organization_id: string };
type StaffRow = {
  id: string;
  property_id: string;
  display_name: string;
  role: string;
  desk_role: string | null;
  employee_code: string | null;
  home_route: string;
  pin_hash: string | null;
  pin_reset_required: boolean;
  can_login: boolean;
  active: boolean;
};

async function resolveProperty(slugOrId: string): Promise<PropertyRow> {
  assertDb();
  const byUuid = uuidSchema.safeParse(slugOrId);
  const rows = await queryParams<PropertyRow>(
    byUuid.success
      ? `SELECT id, slug, name, organization_id FROM v2.properties WHERE id = $1::uuid LIMIT 1`
      : `SELECT id, slug, name, organization_id FROM v2.properties WHERE slug = $1 LIMIT 1`,
    [slugOrId],
  );
  const row = rows[0];
  if (!row) throw Object.assign(new Error("Property not found"), { statusCode: 404 });
  return row;
}

export async function registerAuthPinRoutes(app: FastifyInstance) {
  /** Staff property list — requires hotel_desk gate token (exclusive per hotel). */
  app.get("/v1/auth/properties", async (req, reply) => {
    try {
      assertDb();
      const claims = verifyDeskToken(bearerToken(req.headers.authorization));
      if (!claims || (claims.role !== "hotel_desk" && claims.role !== "staff" && claims.role !== "owner" && claims.role !== "super_admin")) {
        return reply.code(401).send({ ok: false, error: "Hotel desk unlock required" });
      }
      const orgWide =
        claims.role === "owner" ||
        claims.role === "super_admin" ||
        (claims.role === "staff" && isOwnerDeskRole(claims.deskRole) && Boolean(claims.organizationId));
      const rows =
        orgWide
          ? await queryParams<PropertyRow>(
              `SELECT id, slug, name, organization_id FROM v2.properties
               WHERE organization_id = $1::uuid
                 AND slug <> 'demo-hotel'
                 AND lower(name) NOT IN ('demo', 'demo hotel')
                 AND slug NOT LIKE '%seed%'
                 AND name NOT ILIKE '%seed archive%'
               ORDER BY name ASC`,
              [String(claims.organizationId ?? "")],
            )
          : await queryParams<PropertyRow>(
              `SELECT id, slug, name, organization_id FROM v2.properties
               WHERE id = $1::uuid LIMIT 1`,
              [claims.propertyId],
            );
      return { ok: true, properties: rows ?? [] };
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "Property list failed";
      req.log.error({ err }, "[auth/properties]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  /** Org owner property switcher — requires verified owner or super_admin JWT. */
  app.get<{ Querystring: { email?: string } }>("/v1/auth/owner/properties", async (req, reply) => {
    try {
      assertDb();
      const claims = verifyDeskToken(bearerToken(req.headers.authorization));
      if (!claims) {
        return reply.code(401).send({ ok: false, error: "Authentication required" });
      }
      if (claims.role !== "owner" && claims.role !== "super_admin") {
        return reply.code(403).send({ ok: false, error: "Owner role required" });
      }
      const orgId = claims.organizationId;
      if (!orgId || !uuidSchema.safeParse(orgId).success) {
        return reply.code(403).send({ ok: false, error: "Organization scope missing from session" });
      }
      const members = await queryParams<{
        organization_id: string;
        role: string;
        auth_user_id: string;
        email: string;
      }>(
        `SELECT organization_id, role, auth_user_id, email
         FROM v2.org_members WHERE organization_id = $1::uuid LIMIT 1`,
        [orgId],
      );
      const member = members[0];
      if (!member) {
        return reply.code(404).send({ ok: false, error: "Owner not found" });
      }
      const properties = await queryParams<PropertyRow>(
        `SELECT id, slug, name, organization_id
         FROM v2.properties
         WHERE organization_id = $1::uuid
           AND slug <> 'demo-hotel'
           AND lower(name) NOT IN ('demo', 'demo hotel')
           AND slug NOT LIKE '%seed%'
           AND name NOT ILIKE '%seed archive%'
         ORDER BY name ASC`,
        [orgId],
      );
      return {
        ok: true,
        owner: {
          email: member.email,
          role: member.role,
          authUserId: member.auth_user_id,
          organizationId: member.organization_id,
        },
        properties: properties ?? [],
      };
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "Owner properties failed";
      req.log.error({ err }, "[auth/owner/properties]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  app.get<{ Querystring: { propertySlug?: string; propertyId?: string } }>(
    "/v1/auth/staff",
    async (req, reply) => {
      try {
        const claims = verifyDeskToken(bearerToken(req.headers.authorization));
        if (!claims || (claims.role !== "hotel_desk" && claims.role !== "staff" && claims.role !== "owner" && claims.role !== "super_admin")) {
          return reply.code(401).send({ ok: false, error: "Hotel desk unlock required" });
        }
        const key = req.query.propertyId || req.query.propertySlug || claims.propertyId;
        if (!key) {
          return reply.code(400).send({ ok: false, error: "propertySlug or propertyId required" });
        }
        const property = await resolveProperty(key);
        if (claims.role === "owner") {
          if (!claims.organizationId || property.organization_id !== claims.organizationId) {
            return reply.code(403).send({ ok: false, error: "Hotel is outside your organization" });
          }
        } else if (claims.role !== "super_admin" && property.id !== claims.propertyId) {
          return reply.code(403).send({ ok: false, error: "Staff list is exclusive to unlocked hotel" });
        }
        const staff = await queryParams<Record<string, unknown>>(
          `SELECT id, property_id, display_name, role, desk_role, employee_code, home_route,
                  (pin_hash IS NOT NULL) AS pin_set, pin_reset_required, can_login, active
           FROM v2.staff
           WHERE property_id = $1::uuid
             AND active = true
             AND can_login = true
           ORDER BY display_name`,
          [property.id],
        );
        return {
          ok: true,
          property,
          staff: (staff ?? []).map((s) => {
            const deskRole = (s.desk_role ?? s.role) as string | null;
            const employeeCode = s.employee_code as string | null;
            const homeRoute = homeRouteForStaff({
              deskRole,
              homeRoute: s.home_route as string | null,
              employeeCode,
            });
            return {
              id: s.id,
              fullName: s.display_name,
              employeeCode,
              deskRole,
              homeRoute,
              pinSet: Boolean(s.pin_set),
              pinResetRequired: Boolean(s.pin_reset_required),
              canAccessDesk: true,
            };
          }),
        };
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode ?? 500;
        const message = err instanceof Error ? err.message : "Staff list failed";
        req.log.error({ err }, "[auth/staff]");
        return reply.code(status).send({ ok: false, error: message });
      }
    },
  );

  const pinBody = z.object({
    propertySlug: z.string().min(1).optional(),
    propertyId: z.string().uuid().optional(),
    /** Optional — omit for anonymous PIN pad (match by PIN only). */
    staffId: z.string().uuid().optional(),
    pin: z.string().regex(/^\d{4,8}$/),
    confirmPin: z.string().regex(/^\d{4,8}$/).optional(),
  });

  app.post("/v1/auth/pin", async (req, reply) => {
    try {
      const gate = verifyDeskToken(bearerToken(req.headers.authorization));
      /* Hotel email login issues role "owner"; code/PIN unlock uses "hotel_desk". */
      if (!gate || (gate.role !== "hotel_desk" && gate.role !== "staff" && gate.role !== "owner")) {
        return reply.code(401).send({ ok: false, error: "Hotel desk unlock required before staff PIN" });
      }
      const body = pinBody.parse(req.body);
      const key = body.propertyId || body.propertySlug || gate.propertyId;
      if (!key) {
        return reply.code(400).send({ ok: false, error: "propertySlug or propertyId required" });
      }
      const property = await resolveProperty(key);
      if (property.id !== gate.propertyId) {
        return reply.code(403).send({ ok: false, error: "PIN unlock exclusive to gated hotel" });
      }

      let staff: StaffRow | undefined;
      if (body.staffId) {
        const rows = await queryParams<StaffRow>(
          `SELECT id, property_id, display_name, role, desk_role, employee_code, home_route,
                  pin_hash, pin_reset_required, can_login, active
           FROM v2.staff
           WHERE id = $1::uuid AND property_id = $2::uuid
           LIMIT 1`,
          [body.staffId, property.id],
        );
        staff = rows[0];
      } else {
        /* Anonymous pad: scan active desk logins — do not reveal which staff exist. */
        const rows = await queryParams<StaffRow>(
          `SELECT id, property_id, display_name, role, desk_role, employee_code, home_route,
                  pin_hash, pin_reset_required, can_login, active
           FROM v2.staff
           WHERE property_id = $1::uuid
             AND active = true AND can_login = true
             AND pin_hash IS NOT NULL AND pin_reset_required = false`,
          [property.id],
        );
        for (const row of rows ?? []) {
          if (verifyPin(body.pin, row.pin_hash)) {
            staff = row;
            break;
          }
        }
        if (!staff) {
          return reply.code(401).send({ ok: false, error: "Incorrect PIN" });
        }
      }

      if (!staff || !staff.active || !staff.can_login) {
        return reply.code(401).send({ ok: false, error: "Incorrect PIN" });
      }

      const needsSet = staff.pin_reset_required || !staff.pin_hash;
      if (needsSet) {
        if (!body.staffId) {
          return reply.code(409).send({
            ok: false,
            error: "PIN_SETUP_REQUIRED",
            message: "Ask Operations Lead to complete first-login PIN setup for this staff.",
          });
        }
        if (!body.confirmPin) {
          return reply.code(409).send({
            ok: false,
            error: "PIN_RESET_REQUIRED",
            message: "Set a new 4–8 digit PIN, then confirm it.",
          });
        }
        if (body.confirmPin !== body.pin) {
          return reply.code(400).send({ ok: false, error: "PIN confirmation does not match" });
        }
        const pinHash = hashPin(body.pin);
        await queryParams(
          `UPDATE v2.staff
           SET pin_hash = $1,
               pin_reset_required = false,
               pin_set_at = now(),
               version = version + 1
           WHERE id = $2::uuid AND property_id = $3::uuid`,
          [pinHash, staff.id, property.id],
        );
      } else if (!verifyPin(body.pin, staff.pin_hash)) {
        return reply.code(401).send({ ok: false, error: "Incorrect PIN" });
      }

      const deskRole = staff.desk_role ?? staff.role;
      const homeRoute = homeRouteForStaff({
        deskRole,
        homeRoute: staff.home_route,
        employeeCode: staff.employee_code,
      });
      const token = issueDeskToken({
        sub: staff.id,
        role: "staff",
        propertyId: property.id,
        staffId: staff.id,
        staffName: staff.display_name,
        deskRole,
        employeeCode: staff.employee_code,
        organizationId: property.organization_id,
        homeRoute,
      });

      return {
        ok: true,
        token,
        homeRoute,
        pinWasReset: needsSet,
        staff: {
          id: staff.id,
          fullName: staff.display_name,
          deskRole,
          employeeCode: staff.employee_code,
        },
        property,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid PIN body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "PIN verification failed";
      req.log.error({ err }, "[auth/pin]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  const switchHotelBody = z.object({
    propertyId: z.string().uuid(),
    pin: z.string().regex(/^\d{4,8}$/),
  });

  /**
   * Owner hotel switch from inside the desk: the current owner PIN session proves the
   * organization, and the owner PIN at the target hotel authenticates that hotel.
   * Issues a fresh hotel gate + staff token for the target; never widens to non-owners.
   */
  app.post("/v1/auth/pin/switch-hotel", async (req, reply) => {
    try {
      assertDb();
      const claims = verifyDeskToken(bearerToken(req.headers.authorization));
      if (!claims || claims.role !== "staff" || !isOwnerDeskRole(claims.deskRole)) {
        return reply.code(403).send({ ok: false, error: "Owner PIN session required to switch hotels" });
      }
      if (!claims.organizationId) {
        return reply.code(403).send({ ok: false, error: "Organization scope required" });
      }
      const body = switchHotelBody.parse(req.body ?? {});
      const property = await resolveProperty(body.propertyId);
      if (property.organization_id !== claims.organizationId) {
        return reply.code(403).send({ ok: false, error: "Hotel is outside your organization" });
      }
      if (property.id === claims.propertyId) {
        return reply.code(400).send({ ok: false, error: "Already signed in to this hotel" });
      }
      const owners = await queryParams<StaffRow>(
        `SELECT id, property_id, display_name, role, desk_role, employee_code, home_route,
                pin_hash, pin_reset_required, can_login, active
         FROM v2.staff
         WHERE property_id = $1::uuid
           AND active = true AND can_login = true
           AND pin_hash IS NOT NULL AND pin_reset_required = false
           AND lower(coalesce(desk_role, role)) = 'owner'`,
        [property.id],
      );
      const staff = (owners ?? []).find((row) => verifyPin(body.pin, row.pin_hash));
      if (!staff) {
        req.log.warn(
          { fromPropertyId: claims.propertyId, toPropertyId: property.id, staffId: claims.staffId },
          "[auth/pin/switch-hotel] owner PIN rejected",
        );
        return reply.code(401).send({ ok: false, error: "Incorrect owner PIN for this hotel" });
      }
      const deskRole = staff.desk_role ?? staff.role;
      const homeRoute = homeRouteForStaff({
        deskRole,
        homeRoute: staff.home_route,
        employeeCode: staff.employee_code,
      });
      const hotelToken = issueDeskToken({
        sub: `hotel:${property.id}`,
        propertyId: property.id,
        organizationId: property.organization_id,
        role: "hotel_desk",
        homeRoute: "/pin",
      });
      const token = issueDeskToken({
        sub: staff.id,
        role: "staff",
        propertyId: property.id,
        staffId: staff.id,
        staffName: staff.display_name,
        deskRole,
        employeeCode: staff.employee_code,
        organizationId: property.organization_id,
        homeRoute,
      });
      req.log.info(
        {
          fromPropertyId: claims.propertyId,
          toPropertyId: property.id,
          fromStaffId: claims.staffId,
          toStaffId: staff.id,
        },
        "[auth/pin/switch-hotel] owner switched hotel",
      );
      return {
        ok: true,
        hotelToken,
        token,
        homeRoute,
        staff: {
          id: staff.id,
          fullName: staff.display_name,
          deskRole,
          employeeCode: staff.employee_code,
        },
        property,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid switch request" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "Hotel switch failed";
      req.log.error({ err }, "[auth/pin/switch-hotel]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  /** Server-side manager override PIN verification (replaces hardcoded client PINs). */
  app.post("/v1/auth/verify-manager-pin", async (req, reply) => {
    const claims = verifyDeskToken(bearerToken(req.headers.authorization));
    if (!claims || claims.role === "hotel_desk") {
      return reply.code(401).send({ ok: false, error: "Unlocked staff session required" });
    }
    const body = z
      .object({
        pin: z.string().regex(/^\d{4,8}$/),
        propertyId: z.string().uuid().optional(),
      })
      .safeParse(req.body ?? {});
    if (!body.success) {
      return reply.code(400).send({ ok: false, error: "Enter a 4–8 digit manager PIN" });
    }
    const targetPropertyId = body.data.propertyId ?? claims.propertyId;
    if (claims.role !== "super_admin" && targetPropertyId !== claims.propertyId) {
      return reply.code(403).send({ ok: false, error: "Property mismatch" });
    }
    const check = await verifyManagerPinForProperty(targetPropertyId, body.data.pin);
    if (!check.ok) {
      return reply.code(401).send(check);
    }
    return check;
  });
}

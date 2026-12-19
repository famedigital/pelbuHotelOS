/**
 * Hotel org email/password login via Supabase GoTrue → owner JWT for PIN pad.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { queryRaw, requireDb } from "@hos-v2/db";
import { bearerToken, issueDeskToken, verifyDeskToken } from "../platform/desk-token.js";
import { gotrueSignInWithPassword } from "../platform/gotrue.js";

function assertDb() {
  const gate = requireDb();
  if (!gate.ok) {
    throw Object.assign(new Error("DATABASE_REQUIRED"), { statusCode: 503 });
  }
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  propertyId: z.string().uuid().optional(),
});

const switchBody = z.object({
  propertyId: z.string().uuid().optional(),
  propertySlug: z.string().min(1).optional(),
});

type MemberRow = {
  organization_id: string;
  auth_user_id: string;
  email: string;
  role: string;
  last_property_id: string | null;
};

type PropertyRow = {
  id: string;
  slug: string;
  name: string;
  organization_id: string;
  room_count?: number | string;
};

export async function registerAuthHotelEmailRoutes(app: FastifyInstance) {
  app.post("/v1/auth/hotel/login", async (req, reply) => {
    try {
      assertDb();
      const body = loginBody.parse(req.body);
      const email = body.email.trim().toLowerCase();

      const auth = await gotrueSignInWithPassword(email, body.password);
      if (!auth.ok) {
        req.log.warn({ status: auth.status, err: auth.error }, "[auth/hotel/login] gotrue");
        return reply.code(auth.status === 503 ? 503 : 401).send({
          ok: false,
          error: auth.error === "Auth unreachable" ? auth.error : "Incorrect email or password",
        });
      }

      const userId = auth.user.id;
      const members = (await queryRaw(
        `SELECT organization_id, auth_user_id, email, role, last_property_id
         FROM v2.org_members
         WHERE auth_user_id = ${sqlLiteral(userId)}
            OR lower(email) = ${sqlLiteral(email)}
         LIMIT 1`,
      )) as MemberRow[];
      const member = members?.[0];
      if (!member) {
        return reply.code(403).send({
          ok: false,
          error: "No hotel organization membership for this account",
        });
      }

      // Live hotels only in the picker — hide demo / seed-archive shells.
      const properties = (await queryRaw(
        `SELECT p.id, p.slug, p.name, p.organization_id,
                (SELECT count(*)::int FROM v2.rooms r WHERE r.property_id = p.id) AS room_count
         FROM v2.properties p
         WHERE p.organization_id = ${sqlLiteral(member.organization_id)}
           AND p.slug <> 'demo-hotel'
           AND lower(p.name) NOT IN ('demo', 'demo hotel')
           AND p.slug NOT LIKE '%seed%'
           AND p.name NOT ILIKE '%seed archive%'
         ORDER BY p.name ASC`,
      )) as PropertyRow[];
      if (!properties?.length) {
        return reply.code(404).send({ ok: false, error: "No live properties for this organization" });
      }

      const last =
        member.last_property_id
          ? properties.find((p) => p.id === member.last_property_id)
          : undefined;
      const property =
        (body.propertyId
          ? properties.find((p) => p.id === body.propertyId)
          : undefined) ||
        last ||
        properties[0]!;

      const token = issueDeskToken({
        sub: member.auth_user_id,
        role: "owner",
        propertyId: property.id,
        organizationId: member.organization_id,
        staffName: member.email,
        deskRole: member.role,
        homeRoute: "/pin",
      });

      const mapProp = (p: PropertyRow) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        organization_id: p.organization_id,
        roomCount: Number(p.room_count ?? 0),
      });

      return {
        ok: true,
        token,
        homeRoute: "/pin",
        email: member.email,
        orgRole: member.role,
        property: mapProp(property),
        properties: properties.map(mapProp),
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "Hotel login failed";
      req.log.error({ err }, "[auth/hotel/login]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  /** Re-gate owner JWT onto another property in the same organization (PIN hotel picker). */
  app.post("/v1/auth/hotel/switch-property", async (req, reply) => {
    try {
      assertDb();
      const claims = verifyDeskToken(bearerToken(req.headers.authorization));
      if (!claims || claims.role !== "owner" || !claims.organizationId) {
        return reply.code(401).send({ ok: false, error: "Owner hotel session required to switch hotels" });
      }
      const body = switchBody.parse(req.body ?? {});
      const key = body.propertyId || body.propertySlug;
      if (!key) {
        return reply.code(400).send({ ok: false, error: "propertyId or propertySlug required" });
      }
      const properties = (await queryRaw(
        body.propertyId
          ? `SELECT p.id, p.slug, p.name, p.organization_id,
                    (SELECT count(*)::int FROM v2.rooms r WHERE r.property_id = p.id) AS room_count
             FROM v2.properties p
             WHERE p.id = ${sqlLiteral(body.propertyId!)} LIMIT 1`
          : `SELECT p.id, p.slug, p.name, p.organization_id,
                    (SELECT count(*)::int FROM v2.rooms r WHERE r.property_id = p.id) AS room_count
             FROM v2.properties p
             WHERE p.slug = ${sqlLiteral(body.propertySlug!)} LIMIT 1`,
      )) as PropertyRow[];
      const property = properties?.[0];
      if (!property) {
        return reply.code(404).send({ ok: false, error: "Property not found" });
      }
      if (property.organization_id !== claims.organizationId) {
        return reply.code(403).send({ ok: false, error: "Hotel is outside your organization" });
      }
      const switched = {
        id: property.id,
        slug: property.slug,
        name: property.name,
        organization_id: property.organization_id,
        roomCount: Number(property.room_count ?? 0),
      };
      if (property.id === claims.propertyId) {
        return {
          ok: true,
          token: bearerToken(req.headers.authorization),
          property: switched,
        };
      }
      await queryRaw(
        `UPDATE v2.org_members
         SET last_property_id = ${sqlLiteral(property.id)}
         WHERE auth_user_id = ${sqlLiteral(claims.sub)}
            OR (organization_id = ${sqlLiteral(claims.organizationId)} AND lower(email) = ${sqlLiteral(
              String(claims.staffName ?? "").toLowerCase(),
            )})`,
      );
      const token = issueDeskToken({
        sub: claims.sub,
        role: "owner",
        propertyId: property.id,
        organizationId: claims.organizationId,
        staffName: claims.staffName,
        deskRole: claims.deskRole,
        homeRoute: "/pin",
      });
      return {
        ok: true,
        token,
        property: switched,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "Hotel switch failed";
      req.log.error({ err }, "[auth/hotel/switch-property]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });
}

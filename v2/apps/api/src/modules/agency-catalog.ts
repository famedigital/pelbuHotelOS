/**
 * T1 — agency catalog hotels, activities, trip templates
 */
import {
  CATALOG_ACTIVITY_SEEDS,
  CATALOG_HOTEL_SEEDS,
  PLATFORM_TRIP_TEMPLATES,
  activitiesByCityKey,
  agencyOrgIdFromActor,
  hotelsByDzongkhag,
  listPlatformTripTemplates,
  permission,
} from "@hos-v2/domain";
import { queryRaw, requireDb } from "@hos-v2/db";
import { z } from "zod";
import { assertPermission } from "../platform/command.js";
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

let seedPromise: Promise<void> | null = null;

async function ensureCatalogSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const dbGate = requireDb();
    if (!dbGate.ok) return;

    for (const h of CATALOG_HOTEL_SEEDS) {
      const id = sqlUuid(h.id);
      if (!id) continue;
      await queryRaw(
        `INSERT INTO v2.agency_catalog_hotels (
           id, kind, name, dzongkhag, city, phone, email, url, subtype, active
         ) VALUES (
           '${id}'::uuid, '${sqlText(h.kind)}', '${sqlText(h.name)}',
           '${sqlText(h.dzongkhag)}', '${sqlText(h.city)}',
           ${h.phone ? `'${sqlText(h.phone)}'` : "NULL"},
           ${h.email ? `'${sqlText(h.email)}'` : "NULL"},
           ${h.url ? `'${sqlText(h.url)}'` : "NULL"},
           ${h.subtype ? `'${sqlText(h.subtype)}'` : "NULL"},
           true
         )
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           dzongkhag = EXCLUDED.dzongkhag,
           city = EXCLUDED.city,
           phone = EXCLUDED.phone,
           email = EXCLUDED.email,
           url = EXCLUDED.url,
           subtype = EXCLUDED.subtype,
           updated_at = now()`,
      );
    }

    for (const t of PLATFORM_TRIP_TEMPLATES) {
      const id = sqlUuid(t.id);
      if (!id) continue;
      await queryRaw(
        `INSERT INTO v2.agency_trip_templates (
           id, agency_org_id, slug, name, subtype, route, day_count, nights,
           vehicle_label, meals, entry_gateway, days_json, stays_json,
           guest_price_json, internal_cost_json, is_platform
         ) VALUES (
           '${id}'::uuid, NULL, '${sqlText(t.slug)}', '${sqlText(t.name)}',
           '${sqlText(t.subtype)}', '${sqlText(t.route)}', ${t.dayCount}, ${t.nights},
           '${sqlText(t.vehicle)}', '${sqlText(t.meals)}', '${sqlText(t.entry)}',
           '${sqlText(JSON.stringify(t.days))}'::jsonb,
           '${sqlText(JSON.stringify(t.stays))}'::jsonb,
           '${sqlText(JSON.stringify(t.guestPrice))}'::jsonb,
           '${sqlText(JSON.stringify(t.internalCost))}'::jsonb,
           true
         )
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           day_count = EXCLUDED.day_count,
           days_json = EXCLUDED.days_json,
           stays_json = EXCLUDED.stays_json,
           guest_price_json = EXCLUDED.guest_price_json,
           internal_cost_json = EXCLUDED.internal_cost_json,
           updated_at = now()`,
      );
    }
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

registerCommand("agency.catalog.ensureSeeded", async (_raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const dbGate = requireDb();
  if (!dbGate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    await ensureCatalogSeeded();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "SEED_FAILED";
    return { ok: false, error: msg, code: "SEED_FAILED" };
  }
  return {
    ok: true,
    data: {
      hotels: CATALOG_HOTEL_SEEDS.length,
      templates: PLATFORM_TRIP_TEMPLATES.length,
      activities: CATALOG_ACTIVITY_SEEDS.length,
    },
  };
});

registerCommand("agency.catalog.hotels.byDzongkhag", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({ dzongkhag: z.string().trim().max(80).optional() })
    .safeParse(raw ?? {});
  const dz = parsed.success ? (parsed.data.dzongkhag ?? "") : "";

  const dbGate = requireDb();
  if (dbGate.ok) {
    try {
      await ensureCatalogSeeded();
    } catch {
      /* fall through to domain seed */
    }
    const safeOrg = sqlUuid(org.orgId)!;
    const filter = dz
      ? `AND (lower(h.dzongkhag) = lower('${sqlText(dz)}') OR lower(h.city) = lower('${sqlText(dz)}'))`
      : "";
    const rows = (await queryRaw(
      `SELECT h.id::text AS id, h.kind, h.name, h.dzongkhag, h.city, h.phone, h.email, h.url, h.subtype,
              h.innora_property_id::text AS innora_property_id,
              EXISTS (
                SELECT 1 FROM v2.agency_org_hotel_links l
                WHERE l.agency_org_id = '${safeOrg}'::uuid
                  AND l.property_id = h.innora_property_id
                  AND l.status = 'active'
              ) AS innora_linked
       FROM v2.agency_catalog_hotels h
       WHERE h.active = true ${filter}
       ORDER BY h.dzongkhag, h.name
       LIMIT 200`,
    )) as Record<string, unknown>[];

    // Also surface linked Innora properties not yet in catalog
    const linked = (await queryRaw(
      `SELECT p.id::text AS property_id, p.name AS property_name, p.slug
       FROM v2.agency_org_hotel_links l
       JOIN v2.properties p ON p.id = l.property_id
       WHERE l.agency_org_id = '${safeOrg}'::uuid AND l.status = 'active'
       ORDER BY p.name`,
    )) as { property_id: string; property_name: string; slug: string }[];

    return {
      ok: true,
      data: {
        hotels: rows.map((r) => ({
          id: String(r.id),
          kind: String(r.kind),
          name: String(r.name),
          dzongkhag: String(r.dzongkhag),
          city: String(r.city),
          phone: r.phone ? String(r.phone) : null,
          email: r.email ? String(r.email) : null,
          url: r.url ? String(r.url) : null,
          subtype: r.subtype ? String(r.subtype) : null,
          innoraPropertyId: r.innora_property_id ? String(r.innora_property_id) : null,
          innoraLinked: Boolean(r.innora_linked),
          hasLiveInventory: Boolean(r.innora_linked),
        })),
        innoraLinks: linked.map((l) => ({
          propertyId: l.property_id,
          propertyName: l.property_name,
          slug: l.slug,
          hasLiveInventory: true,
        })),
      },
    };
  }

  const domainHotels = hotelsByDzongkhag(dz);
  return {
    ok: true,
    data: {
      hotels: domainHotels.map((h) => ({
        ...h,
        innoraPropertyId: null,
        innoraLinked: false,
        hasLiveInventory: false,
      })),
      innoraLinks: [],
    },
  };
});

registerCommand("agency.catalog.activities.list", async (raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const parsed = z
    .object({ cityKey: z.string().trim().max(80).optional() })
    .safeParse(raw ?? {});
  const cityKey = parsed.success ? (parsed.data.cityKey ?? "") : "";
  const list = cityKey ? activitiesByCityKey(cityKey) : [...CATALOG_ACTIVITY_SEEDS];
  return { ok: true, data: { activities: list } };
});

registerCommand("agency.trip.template.list", async (_raw, ctx) => {
  const denied = assertPermission(ctx.actor, permission("agency", "trips.read"));
  if (denied) return denied;
  const org = requireOrg(ctx.actor);
  if (!org.ok) return org.error;
  const dbGate = requireDb();
  if (dbGate.ok) {
    try {
      await ensureCatalogSeeded();
    } catch {
      /* domain fallback */
    }
    const rows = (await queryRaw(
      `SELECT id::text AS id, slug, name, subtype, route, day_count
       FROM v2.agency_trip_templates
       WHERE is_platform = true OR agency_org_id = '${sqlUuid(org.orgId)}'::uuid
       ORDER BY is_platform DESC, name ASC`,
    )) as {
      id: string;
      slug: string;
      name: string;
      subtype: string;
      route: string;
      day_count: number;
    }[];
    if (rows.length) {
      return {
        ok: true,
        data: {
          templates: rows.map((r) => ({
            id: r.id,
            slug: r.slug,
            name: r.name,
            subtype: r.subtype,
            route: r.route,
            dayCount: Number(r.day_count),
          })),
        },
      };
    }
  }
  return { ok: true, data: { templates: listPlatformTripTemplates() } };
});

export { ensureCatalogSeeded };

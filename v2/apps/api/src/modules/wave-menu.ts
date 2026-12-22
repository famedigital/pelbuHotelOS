/**
 * Menu admin — register / edit v2.menu_items, link bar sell packs to Stock SKU codes.
 * All SQL is parameterized and scoped by property_id. Outlet IDs resolve per tenant.
 */
import { queryParams, requireDb, withSqlTransaction } from "@hos-v2/db";
import {
  BHUTAN_MENU_LIBRARY,
  libraryEntryOnMenu,
  menuLibraryEntry,
  normalizeMenuName,
  permission,
} from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import {
  hydratePosMenuFromPublicDb,
  invalidatePosMenuHydration,
} from "../platform/pos-menu-hydrate.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

const CATEGORIES = [
  "restaurant",
  "bar",
  "cafe",
  "room_service",
  "banquet",
] as const;

const STATIONS = ["kitchen", "bar", "pass", "bakery"] as const;
const SELL_SIZES = ["pek", "bottle", "single", "case"] as const;

function stationForCategory(category: string, station?: string | null): string {
  const s = (station ?? "").toLowerCase().trim();
  if ((STATIONS as readonly string[]).includes(s)) return s;
  if (category === "bar") return "bar";
  if (category === "cafe") return "pass";
  return "kitchen";
}

type MenuDbRow = {
  id: string;
  name: string;
  category: string | null;
  net_price: string | number;
  outlet_id: string | null;
  active: boolean | null;
  station: string | null;
  sell_size: string | null;
  inventory_sku_code: string | null;
  barcode: string | null;
  cost_price: string | number | null;
  gst_rate: string | number | null;
  sku_code: string | null;
  description: string | null;
  version: number | null;
};

function mapRow(r: MenuDbRow) {
  return {
    id: r.id,
    name: r.name,
    category: (r.category || "restaurant").toLowerCase(),
    netPrice: Number(r.net_price) || 0,
    outletId: r.outlet_id,
    active: r.active !== false,
    station: r.station,
    sellSize: r.sell_size,
    inventorySkuCode: r.inventory_sku_code,
    barcode: r.barcode,
    costPrice: Number(r.cost_price ?? 0),
    gstRate: Number(r.gst_rate ?? 0.05),
    skuCode: r.sku_code,
    description: r.description,
    version: r.version ?? 1,
  };
}

/** Outlet profiles (v2.pos_outlets) are optional; menu_items.outlet_id is nullable and POS falls back per category. */
async function outletIdForProperty(
  propertyId: string,
  category: string,
): Promise<string | null> {
  const present = await queryParams<{ ok: boolean }>(
    `SELECT to_regclass('v2.pos_outlets') IS NOT NULL AS ok`,
    [],
  );
  if (!present[0]?.ok) return null;
  const wanted = category === "bar" ? "bar" : "restaurant";
  const rows = await queryParams<{ id: string }>(
    `SELECT id::text AS id
     FROM v2.pos_outlets
     WHERE property_id = $1::uuid AND active = true
     ORDER BY CASE WHEN outlet_type = $2 THEN 0 ELSE 1 END, created_at ASC
     LIMIT 1`,
    [propertyId, wanted],
  );
  return rows[0]?.id ?? null;
}

async function bumpCatalogRev(propertyId: string): Promise<void> {
  await queryParams(
    `UPDATE v2.properties SET catalog_rev = COALESCE(catalog_rev, 1) + 1 WHERE id = $1::uuid`,
    [propertyId],
  );
}

const MENU_RETURNING = `id::text AS id, name, category, net_price, outlet_id::text AS outlet_id,
            active, station, sell_size, inventory_sku_code, barcode, cost_price, gst_rate,
            sku_code, description, version`;

registerCommand("menu.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      includeInactive: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const dbGate = requireDb();
  if (!dbGate.ok) {
    store.ensurePosCatalog(input.propertyId);
    const mem = store.menuItems
      .filter((m) => m.propertyId === input.propertyId)
      .filter((m) => input.includeInactive || m.active)
      .map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        netPrice: m.netPrice,
        outletId: m.outletId,
        active: m.active,
        station: m.station,
        sellSize: m.sellSize ?? null,
        inventorySkuCode: m.inventorySkuCode ?? null,
        barcode: null,
        costPrice: 0,
        gstRate: 0.05,
        skuCode: null,
        description: null,
        version: 1,
      }));
    return { ok: true, data: { items: mem, source: "memory" as const } };
  }

  const rows = await queryParams<MenuDbRow>(
    `SELECT ${MENU_RETURNING}
     FROM v2.menu_items
     WHERE property_id = $1::uuid
       AND ($2::boolean OR coalesce(active, true) = true)
     ORDER BY category NULLS LAST, name`,
    [input.propertyId, Boolean(input.includeInactive)],
  );

  return {
    ok: true,
    data: {
      items: rows.map(mapRow),
      source: "v2" as const,
    },
  };
});

registerCommand("menu.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(120),
      category: z.enum(CATEGORIES),
      netPrice: z.number().finite().nonnegative().max(1_000_000),
      station: z.enum(STATIONS).optional().nullable(),
      sellSize: z.enum(SELL_SIZES).optional().nullable(),
      inventorySkuCode: z
        .string()
        .trim()
        .max(48)
        .optional()
        .nullable()
        .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null)),
      barcode: z.string().trim().max(64).optional().nullable(),
      costPrice: z.number().finite().nonnegative().max(1_000_000).optional(),
      gstRate: z.number().min(0).max(0.5).optional(),
      skuCode: z.string().trim().max(48).optional().nullable(),
      description: z.string().trim().max(500).optional().nullable(),
      active: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);

  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  if (input.sellSize && !input.inventorySkuCode) {
    return {
      ok: false,
      error: "Bar sell size requires a Stock SKU code (e.g. BAR-RED-LABEL)",
      code: "MENU_SKU",
    };
  }

  const station = stationForCategory(input.category, input.station);
  const active = input.active !== false;
  const sellSize = input.sellSize ?? null;
  const skuCode = input.inventorySkuCode ?? null;
  const barcode = input.barcode?.trim() || null;
  const costPrice = input.costPrice ?? 0;
  const gstRate = input.gstRate ?? 0.05;
  const productSku = input.skuCode?.trim() || skuCode;
  const description = input.description?.trim() || null;

  const dbGate = requireDb();
  if (!dbGate.ok) {
    return {
      ok: false,
      error: "DATABASE_REQUIRED — Menu admin needs Postgres",
      code: "DATABASE_REQUIRED",
    };
  }

  const outletId = await outletIdForProperty(input.propertyId, input.category);
  let row: MenuDbRow | undefined;

  if (input.id) {
    const updated = await queryParams<MenuDbRow>(
      `UPDATE v2.menu_items
       SET name = $3,
           category = $4,
           net_price = $5,
           outlet_id = $6::uuid,
           station = $7,
           sell_size = $8,
           inventory_sku_code = $9,
           active = $10,
           barcode = $11,
           cost_price = $12,
           gst_rate = $13,
           sku_code = $14,
           description = $15,
           version = version + 1
       WHERE id = $1::uuid
         AND property_id = $2::uuid
       RETURNING ${MENU_RETURNING}`,
      [
        input.id,
        input.propertyId,
        input.name,
        input.category,
        input.netPrice,
        outletId,
        station,
        sellSize,
        skuCode,
        active,
        barcode,
        costPrice,
        gstRate,
        productSku,
        description,
      ],
    );
    row = updated[0];
    if (!row) {
      return { ok: false, error: "Menu item not found", code: "NOT_FOUND" };
    }
  } else {
    const inserted = await queryParams<MenuDbRow>(
      `INSERT INTO v2.menu_items (
         property_id, outlet_id, name, category, net_price, active, version,
         station, sell_size, inventory_sku_code, barcode, cost_price, gst_rate,
         sku_code, description
       ) VALUES (
         $1::uuid, $2::uuid, $3, $4, $5, $6, 1,
         $7, $8, $9, $10, $11, $12, $13, $14
       )
       RETURNING ${MENU_RETURNING}`,
      [
        input.propertyId,
        outletId,
        input.name,
        input.category,
        input.netPrice,
        active,
        station,
        sellSize,
        skuCode,
        barcode,
        costPrice,
        gstRate,
        productSku,
        description,
      ],
    );
    row = inserted[0];
    if (!row) {
      return { ok: false, error: "Insert failed", code: "INSERT" };
    }
  }

  await bumpCatalogRev(input.propertyId);
  invalidatePosMenuHydration(input.propertyId);
  await hydratePosMenuFromPublicDb(input.propertyId, { force: true });

  ctx.audit({
    action: input.id ? "menu.update" : "menu.create",
    entityType: "menu_item",
    entityId: row.id,
    after: mapRow(row),
  });

  return { ok: true, data: mapRow(row) };
});

async function menuPresence(propertyId: string): Promise<{
  catalogSkus: Set<string>;
  names: Set<string>;
}> {
  const rows = await queryParams<{ name: string; catalog_sku: string | null }>(
    `SELECT name, catalog_sku FROM v2.menu_items WHERE property_id = $1::uuid`,
    [propertyId],
  );
  return {
    catalogSkus: new Set(rows.flatMap((r) => (r.catalog_sku ? [r.catalog_sku] : []))),
    names: new Set(rows.map((r) => normalizeMenuName(r.name))),
  };
}

/** Predefined Bhutan menu library with an `onMenu` flag for this property. */
registerCommand("menu.library", async (raw, ctx) => {
  const input = z
    .object({ propertyId: z.string().uuid(), idempotencyKey: idempotencyKeySchema })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const dbGate = requireDb();
  if (!dbGate.ok) {
    return { ok: false, error: "DATABASE_REQUIRED — Menu library needs Postgres", code: "DATABASE_REQUIRED" };
  }
  const presence = await menuPresence(input.propertyId);
  return {
    ok: true,
    data: {
      items: BHUTAN_MENU_LIBRARY.map((e) => ({ ...e, onMenu: libraryEntryOnMenu(e, presence) })),
    },
  };
});

/**
 * Add selected library rows to this property's menu in one transaction.
 * Rows already on the menu (same library key or same name) are skipped, never duplicated.
 */
registerCommand("menu.addFromLibrary", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      items: z
        .array(
          z.object({
            key: z.string().trim().min(1).max(64),
            netPrice: z.number().finite().positive().max(1_000_000).optional(),
          }),
        )
        .min(1)
        .max(300),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const dbGate = requireDb();
  if (!dbGate.ok) {
    return { ok: false, error: "DATABASE_REQUIRED — Menu library needs Postgres", code: "DATABASE_REQUIRED" };
  }

  const unknown = input.items.filter((i) => !menuLibraryEntry(i.key)).map((i) => i.key);
  if (unknown.length > 0) {
    return { ok: false, error: `Unknown library item: ${unknown.join(", ")}`, code: "MENU_LIBRARY_KEY" };
  }

  const outletByCategory = {
    restaurant: await outletIdForProperty(input.propertyId, "restaurant"),
    cafe: await outletIdForProperty(input.propertyId, "cafe"),
    bar: await outletIdForProperty(input.propertyId, "bar"),
  };

  const result = await withSqlTransaction(async (q) => {
    const prop = await q<{ id: string }>(
      `SELECT id::text AS id FROM v2.properties WHERE id = $1::uuid FOR UPDATE`,
      [input.propertyId],
    );
    if (!prop[0]) return { added: [] as string[], skipped: [] as string[], missingProperty: true };

    const existing = await q<{ name: string; catalog_sku: string | null }>(
      `SELECT name, catalog_sku FROM v2.menu_items WHERE property_id = $1::uuid`,
      [input.propertyId],
    );
    const presence = {
      catalogSkus: new Set(existing.flatMap((r) => (r.catalog_sku ? [r.catalog_sku] : []))),
      names: new Set(existing.map((r) => normalizeMenuName(r.name))),
    };

    const added: string[] = [];
    const skipped: string[] = [];
    for (const pick of input.items) {
      const entry = menuLibraryEntry(pick.key)!;
      if (libraryEntryOnMenu(entry, presence)) {
        skipped.push(entry.name);
        continue;
      }
      const ins = await q<{ id: string }>(
        `INSERT INTO v2.menu_items (
           property_id, outlet_id, name, category, net_price, active, version,
           station, sell_size, inventory_sku_code, sku_code, sell_online, catalog_sku
         ) VALUES (
           $1::uuid, $2::uuid, $3, $4, $5, true, 1,
           $6, $7, $8, $8, true, $9
         )
         ON CONFLICT (property_id, catalog_sku) WHERE catalog_sku IS NOT NULL DO NOTHING
         RETURNING id::text AS id`,
        [
          input.propertyId,
          outletByCategory[entry.category],
          entry.name,
          entry.category,
          pick.netPrice ?? entry.netPrice,
          entry.station,
          entry.sellSize,
          entry.inventorySkuCode,
          entry.key,
        ],
      );
      if (ins[0]) {
        added.push(entry.name);
        presence.catalogSkus.add(entry.key);
        presence.names.add(normalizeMenuName(entry.name));
      } else {
        skipped.push(entry.name);
      }
    }
    if (added.length > 0) {
      await q(
        `UPDATE v2.properties SET catalog_rev = COALESCE(catalog_rev, 1) + 1 WHERE id = $1::uuid`,
        [input.propertyId],
      );
    }
    return { added, skipped, missingProperty: false };
  });

  if (result.missingProperty) {
    return { ok: false, error: "Property not found", code: "NOT_FOUND" };
  }

  if (result.added.length > 0) {
    invalidatePosMenuHydration(input.propertyId);
    await hydratePosMenuFromPublicDb(input.propertyId, { force: true });
    ctx.audit({
      action: "menu.addFromLibrary",
      entityType: "menu_item",
      entityId: input.propertyId,
      after: { added: result.added, skipped: result.skipped },
    });
  }

  return { ok: true, data: { added: result.added.length, skipped: result.skipped.length, names: result.added } };
});

registerCommand("menu.setActive", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      id: z.string().uuid(),
      active: z.boolean(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);

  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const dbGate = requireDb();
  if (!dbGate.ok) {
    return {
      ok: false,
      error: "DATABASE_REQUIRED — Menu admin needs Postgres",
      code: "DATABASE_REQUIRED",
    };
  }

  const updated = await queryParams<MenuDbRow>(
    `UPDATE v2.menu_items
     SET active = $3,
         version = version + 1
     WHERE id = $1::uuid
       AND property_id = $2::uuid
     RETURNING ${MENU_RETURNING}`,
    [input.id, input.propertyId, input.active],
  );
  const row = updated[0];
  if (!row) {
    return { ok: false, error: "Menu item not found", code: "NOT_FOUND" };
  }

  await bumpCatalogRev(input.propertyId);
  invalidatePosMenuHydration(input.propertyId);
  await hydratePosMenuFromPublicDb(input.propertyId, { force: true });

  ctx.audit({
    action: "menu.setActive",
    entityType: "menu_item",
    entityId: row.id,
    after: mapRow(row),
  });

  return { ok: true, data: mapRow(row) };
});

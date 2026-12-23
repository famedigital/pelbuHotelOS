/**
 * Restaurant floor — tables, QR tokens, guest menu (Gokora hospitality parity).
 */
import { queryParams, requireDb } from "@hos-v2/db";
import { permission } from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { hydratePosMenuFromPublicDb } from "../platform/pos-menu-hydrate.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";
import { guestOrderableIds } from "./wave-hosp-counter.js";

const FALLBACK_OUTLET = "10000000-0000-4000-8000-0000000000a1";

async function outletIdForProperty(propertyId: string): Promise<string> {
  if (!requireDb().ok) return FALLBACK_OUTLET;
  try {
    const rows = await queryParams<{ id: string }>(
      `SELECT id::text AS id
       FROM v2.pos_outlets
       WHERE property_id = $1::uuid AND active = true
       ORDER BY CASE WHEN outlet_type = 'restaurant' THEN 0 ELSE 1 END, created_at ASC
       LIMIT 1`,
      [propertyId],
    );
    return rows[0]?.id ?? FALLBACK_OUTLET;
  } catch (e) {
    console.error("[dining] outletIdForProperty", e);
    return FALLBACK_OUTLET;
  }
}

const DEFAULT_FLOOR: Array<{ label: string; seats: number; sort: number }> = [
  { label: "Counter", seats: 1, sort: 0 },
  { label: "T-01", seats: 2, sort: 1 },
  { label: "T-02", seats: 4, sort: 2 },
  { label: "T-03", seats: 4, sort: 3 },
  { label: "T-04", seats: 4, sort: 4 },
  { label: "T-05", seats: 4, sort: 5 },
  { label: "T-06", seats: 6, sort: 6 },
  { label: "T-07", seats: 6, sort: 7 },
  { label: "T-08", seats: 8, sort: 8 },
  { label: "Bar-1", seats: 2, sort: 9 },
  { label: "Bar-2", seats: 2, sort: 10 },
  { label: "RS", seats: 1, sort: 11 },
];

type DiningRow = {
  id: string;
  propertyId: string;
  outletId: string | null;
  label: string;
  seats: number;
  status: string;
  qrToken: string | null;
  sortOrder: number;
  active: boolean;
};

/** In-memory floor when Postgres dining_tables is unavailable. */
const memTables: DiningRow[] = [];

function newQrToken(): string {
  const raw = crypto.randomUUID().replace(/-/g, "");
  return raw.slice(0, 20);
}

function mapDb(r: {
  id: string;
  property_id: string;
  outlet_id: string | null;
  label: string;
  seats: number;
  status: string;
  qr_token: string | null;
  sort_order: number;
  active: boolean;
}): DiningRow {
  return {
    id: r.id,
    propertyId: r.property_id,
    outletId: r.outlet_id,
    label: r.label,
    seats: Number(r.seats) || 2,
    status: r.status || "free",
    qrToken: r.qr_token,
    sortOrder: Number(r.sort_order) || 0,
    active: r.active !== false,
  };
}

function memForProperty(propertyId: string): DiningRow[] {
  return memTables
    .filter((t) => t.propertyId === propertyId && t.active)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
}

async function listFromDb(propertyId: string): Promise<DiningRow[] | null> {
  const dbGate = requireDb();
  if (!dbGate.ok) return null;
  try {
    const rows = await queryParams<{
      id: string;
      property_id: string;
      outlet_id: string | null;
      label: string;
      seats: number;
      status: string;
      qr_token: string | null;
      sort_order: number;
      active: boolean;
    }>(
      `SELECT id::text AS id, property_id::text AS property_id,
              outlet_id::text AS outlet_id, label, seats, status,
              qr_token, sort_order, active
       FROM v2.dining_tables
       WHERE property_id = $1::uuid
         AND coalesce(active, true) = true
       ORDER BY sort_order, label`,
      [propertyId],
    );
    return rows.map(mapDb);
  } catch (e) {
    console.error("[dining] listFromDb", e);
    return null;
  }
}

async function ensureFloorDb(propertyId: string): Promise<DiningRow[]> {
  const existing = await listFromDb(propertyId);
  if (existing && existing.length > 0) return existing;
  const dbGate = requireDb();
  if (!dbGate.ok) {
    return ensureFloorMem(propertyId);
  }
  const outletId = await outletIdForProperty(propertyId);
  for (const t of DEFAULT_FLOOR) {
    const token = newQrToken();
    try {
      await queryParams(
        `INSERT INTO v2.dining_tables
           (property_id, outlet_id, label, seats, status, qr_token, sort_order, active)
         VALUES ($1::uuid, $2::uuid, $3, $4, 'free', $5, $6, true)
         ON CONFLICT (property_id, label) DO NOTHING`,
        [propertyId, outletId, t.label, t.seats, token, t.sort],
      );
    } catch (e) {
      console.error("[dining] seed table", t.label, e);
    }
  }
  return (await listFromDb(propertyId)) ?? ensureFloorMem(propertyId);
}

function ensureFloorMem(propertyId: string): DiningRow[] {
  const have = memForProperty(propertyId);
  if (have.length > 0) return have;
  for (const t of DEFAULT_FLOOR) {
    memTables.push({
      id: crypto.randomUUID(),
      propertyId,
      outletId: FALLBACK_OUTLET,
      label: t.label,
      seats: t.seats,
      status: "free",
      qrToken: newQrToken(),
      sortOrder: t.sort,
      active: true,
    });
  }
  return memForProperty(propertyId);
}

async function findByToken(token: string): Promise<DiningRow | null> {
  const t = token.trim();
  if (t.length < 8) return null;
  const dbGate = requireDb();
  if (dbGate.ok) {
    try {
      const rows = await queryParams<{
        id: string;
        property_id: string;
        outlet_id: string | null;
        label: string;
        seats: number;
        status: string;
        qr_token: string | null;
        sort_order: number;
        active: boolean;
      }>(
        `SELECT id::text AS id, property_id::text AS property_id,
                outlet_id::text AS outlet_id, label, seats, status,
                qr_token, sort_order, active
         FROM v2.dining_tables
         WHERE qr_token = $1
           AND coalesce(active, true) = true
         LIMIT 1`,
        [t],
      );
      if (rows[0]) return mapDb(rows[0]);
    } catch (e) {
      console.error("[dining] findByToken", e);
    }
  }
  return memTables.find((r) => r.qrToken === t && r.active) ?? null;
}

registerCommand("dining.listTables", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const tables = (await listFromDb(input.propertyId)) ?? memForProperty(input.propertyId);
  return {
    ok: true,
    data: {
      tables: tables.map((t) => ({
        id: t.id,
        label: t.label,
        seats: t.seats,
        status: t.status,
        qrToken: t.qrToken,
        sortOrder: t.sortOrder,
        outletId: t.outletId,
      })),
    },
  };
});

registerCommand("dining.ensureFloor", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const tables = await ensureFloorDb(input.propertyId);
  return {
    ok: true,
    data: {
      tables: tables.map((t) => ({
        id: t.id,
        label: t.label,
        seats: t.seats,
        status: t.status,
        qrToken: t.qrToken,
        sortOrder: t.sortOrder,
        outletId: t.outletId,
      })),
    },
  };
});

registerCommand("dining.ensureQr", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      tableId: z.string().uuid(),
      rotate: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const dbGate = requireDb();
  if (dbGate.ok) {
    try {
      const rows = await queryParams<{ id: string; qr_token: string | null }>(
        `SELECT id::text AS id, qr_token
         FROM v2.dining_tables
         WHERE id = $1::uuid
           AND property_id = $2::uuid
         LIMIT 1`,
        [input.tableId, input.propertyId],
      );
      const row = rows[0];
      if (!row) return { ok: false, error: "Table not found", code: "TABLE" };
      if (row.qr_token && !input.rotate) {
        return { ok: true, data: { tableId: row.id, qrToken: row.qr_token } };
      }
      const qrToken = newQrToken();
      await queryParams(
        `UPDATE v2.dining_tables
         SET qr_token = $1, updated_at = now()
         WHERE id = $2::uuid
           AND property_id = $3::uuid`,
        [qrToken, input.tableId, input.propertyId],
      );
      return { ok: true, data: { tableId: input.tableId, qrToken } };
    } catch (e) {
      console.error("[dining] ensureQr db", e);
    }
  }

  const mem = memTables.find(
    (t) => t.id === input.tableId && t.propertyId === input.propertyId,
  );
  if (!mem) return { ok: false, error: "Table not found", code: "TABLE" };
  if (mem.qrToken && !input.rotate) {
    return { ok: true, data: { tableId: mem.id, qrToken: mem.qrToken } };
  }
  mem.qrToken = newQrToken();
  return { ok: true, data: { tableId: mem.id, qrToken: mem.qrToken } };
});

registerCommand("dining.upsertTable", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      id: z.string().uuid().optional(),
      label: z.string().min(1).max(32),
      seats: z.number().int().min(1).max(40).default(2),
      sortOrder: z.number().int().optional(),
      active: z.boolean().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const sortOrder = input.sortOrder ?? 50;
  const active = input.active ?? true;
  const dbGate = requireDb();
  if (dbGate.ok) {
    try {
      if (input.id) {
        await queryParams(
          `UPDATE v2.dining_tables
           SET label = $1,
               seats = $2,
               sort_order = $3,
               active = $4,
               updated_at = now()
           WHERE id = $5::uuid
             AND property_id = $6::uuid`,
          [input.label, input.seats, sortOrder, active, input.id, input.propertyId],
        );
        return { ok: true, data: { id: input.id } };
      }
      const id = crypto.randomUUID();
      const qrToken = newQrToken();
      const outletId = await outletIdForProperty(input.propertyId);
      await queryParams(
        `INSERT INTO v2.dining_tables
           (id, property_id, outlet_id, label, seats, status, qr_token, sort_order, active)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'free', $6, $7, $8)
         ON CONFLICT (property_id, label) DO UPDATE
           SET seats = EXCLUDED.seats,
               sort_order = EXCLUDED.sort_order,
               active = EXCLUDED.active,
               updated_at = now()`,
        [id, input.propertyId, outletId, input.label, input.seats, qrToken, sortOrder, active],
      );
      return { ok: true, data: { id, qrToken } };
    } catch (e) {
      console.error("[dining] upsertTable", e);
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Upsert failed",
        code: "DINING_UPSERT",
      };
    }
  }

  if (input.id) {
    const mem = memTables.find(
      (t) => t.id === input.id && t.propertyId === input.propertyId,
    );
    if (!mem) return { ok: false, error: "Table not found", code: "TABLE" };
    mem.label = input.label;
    mem.seats = input.seats;
    mem.sortOrder = sortOrder;
    mem.active = active;
    return { ok: true, data: { id: mem.id, qrToken: mem.qrToken } };
  }
  const row: DiningRow = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    outletId: FALLBACK_OUTLET,
    label: input.label,
    seats: input.seats,
    status: "free",
    qrToken: newQrToken(),
    sortOrder,
    active,
  };
  memTables.push(row);
  return { ok: true, data: { id: row.id, qrToken: row.qrToken } };
});

/** Public guest open — used by HTTP route (token is capability). */
export async function diningGuestOpen(token: string): Promise<
  | {
      ok: true;
      data: {
        table: { id: string; label: string; seats: number };
        propertyId: string;
        propertyName: string;
        menu: Array<{
          id: string;
          name: string;
          category: string;
          netPrice: number;
          station: string | null;
          description: string | null;
        }>;
        /** Running table check (null when the tab could not be read). */
        openLines: Array<{ id: string; name: string; qty: number; lineNet: number; status: string }> | null;
        dueNu: number;
        billRequested: boolean;
      };
    }
  | { ok: false; error: string; code?: string }
> {
  const table = await findByToken(token);
  if (!table) return { ok: false, error: "Invalid or expired table QR", code: "QR" };

  store.ensurePosCatalog(table.propertyId);
  await hydratePosMenuFromPublicDb(table.propertyId);

  let propertyName = "Restaurant";
  const dbGate = requireDb();
  if (dbGate.ok) {
    try {
      const props = await queryParams<{ name: string }>(
        `SELECT name FROM v2.properties WHERE id = $1::uuid LIMIT 1`,
        [table.propertyId],
      );
      if (props[0]?.name) propertyName = props[0].name;
    } catch (e) {
      console.error("[dining] guest property name", e);
    }
  }
  const propMem = store.properties.get(table.propertyId);
  if (propMem?.name) propertyName = propMem.name;

  const orderable = dbGate.ok ? await guestOrderableIds(table.propertyId) : new Set<string>();
  const descriptions = new Map<string, string>();
  /* Hydrated menu rows carry the outlet bucket; guests browse by the real menu section. */
  const sections = new Map<string, string>();
  let openLines: Array<{ id: string; name: string; qty: number; lineNet: number; status: string }> | null =
    null;
  let billRequested = false;
  if (dbGate.ok) {
    const detailRows = await queryParams<{ id: string; description: string | null; category: string | null }>(
      `SELECT id::text, description, category FROM v2.menu_items
       WHERE property_id = $1::uuid AND sell_online`,
      [table.propertyId],
    );
    for (const r of detailRows) {
      if (r.description?.trim()) descriptions.set(r.id, r.description.trim());
      if (r.category?.trim()) sections.set(r.id, r.category.trim());
    }
    try {
      const lines = await queryParams<{
        id: string;
        item_name: string;
        qty: number;
        line_net: string;
        line_status: string;
      }>(
        `SELECT l.id::text, l.item_name, l.qty, l.line_net::text, l.line_status
         FROM v2.pos_order_lines l
         JOIN v2.pos_orders o ON o.id = l.order_id AND o.property_id = l.property_id
         WHERE o.property_id = $1::uuid AND o.table_id = $2::uuid AND o.hosp_check
           AND o.status IN ('open','fired')
           AND l.line_status NOT IN ('cancelled','changed','voided')
           AND coalesce(l.voided, false) = false
         ORDER BY l.created_at`,
        [table.propertyId, table.id],
      );
      openLines = lines.map((l) => ({
        id: l.id,
        name: l.item_name,
        qty: Number(l.qty),
        lineNet: Number(l.line_net),
        status: l.line_status,
      }));
      const billRows = await queryParams<{ bill_requested_at: string | null }>(
        `SELECT bill_requested_at::text FROM v2.dining_tables WHERE id = $1::uuid AND property_id = $2::uuid`,
        [table.id, table.propertyId],
      );
      billRequested = Boolean(billRows[0]?.bill_requested_at);
    } catch (e) {
      console.error("[dining] guest table tab read failed", { tableId: table.id, err: e });
      openLines = null;
    }
  }
  const menu = store.menuItems
    .filter(
      (m) =>
        m.propertyId === table.propertyId && m.active && !m.eightySixed && orderable.has(m.id),
    )
    .map((m) => ({
      id: m.id,
      name: m.name,
      category: sections.get(m.id) ?? (m.category || "restaurant"),
      netPrice: m.netPrice,
      station: m.station ?? null,
      description: descriptions.get(m.id) ?? null,
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const dueNu = Math.round((openLines ?? []).reduce((n, l) => n + l.lineNet, 0) * 100) / 100;

  return {
    ok: true,
    data: {
      table: { id: table.id, label: table.label, seats: table.seats },
      propertyId: table.propertyId,
      propertyName,
      menu,
      openLines,
      dueNu,
      billRequested,
    },
  };
}

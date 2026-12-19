/**
 * Restaurant floor — tables, QR tokens, guest menu (Gokora hospitality parity).
 */
import { queryRaw, requireDb } from "@hos-v2/db";
import { permission } from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { hydratePosMenuFromPublicDb } from "../platform/pos-menu-hydrate.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers, registerCommand } from "./registry.js";

const REST_OUTLET = "10000000-0000-4000-8000-0000000000a1";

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

function sqlLit(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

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
    const rows = (await queryRaw(
      `SELECT id::text AS id, property_id::text AS property_id,
              outlet_id::text AS outlet_id, label, seats, status,
              qr_token, sort_order, active
       FROM v2.dining_tables
       WHERE property_id = ${sqlLit(propertyId)}::uuid
         AND coalesce(active, true) = true
       ORDER BY sort_order, label`,
    )) as Array<{
      id: string;
      property_id: string;
      outlet_id: string | null;
      label: string;
      seats: number;
      status: string;
      qr_token: string | null;
      sort_order: number;
      active: boolean;
    }>;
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
  for (const t of DEFAULT_FLOOR) {
    const token = newQrToken();
    try {
      await queryRaw(
        `INSERT INTO v2.dining_tables
           (property_id, outlet_id, label, seats, status, qr_token, sort_order, active)
         VALUES
           (${sqlLit(propertyId)}::uuid, ${sqlLit(REST_OUTLET)}::uuid,
            ${sqlLit(t.label)}, ${t.seats}, 'free', ${sqlLit(token)}, ${t.sort}, true)
         ON CONFLICT (property_id, label) DO NOTHING`,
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
      outletId: REST_OUTLET,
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
      const rows = (await queryRaw(
        `SELECT id::text AS id, property_id::text AS property_id,
                outlet_id::text AS outlet_id, label, seats, status,
                qr_token, sort_order, active
         FROM v2.dining_tables
         WHERE qr_token = ${sqlLit(t)}
           AND coalesce(active, true) = true
         LIMIT 1`,
      )) as Array<{
        id: string;
        property_id: string;
        outlet_id: string | null;
        label: string;
        seats: number;
        status: string;
        qr_token: string | null;
        sort_order: number;
        active: boolean;
      }>;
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
    assertPermission(ctx.actor, permission("pos", "write")) ??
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
      const rows = (await queryRaw(
        `SELECT id::text AS id, qr_token
         FROM v2.dining_tables
         WHERE id = ${sqlLit(input.tableId)}::uuid
           AND property_id = ${sqlLit(input.propertyId)}::uuid
         LIMIT 1`,
      )) as Array<{ id: string; qr_token: string | null }>;
      const row = rows[0];
      if (!row) return { ok: false, error: "Table not found", code: "TABLE" };
      if (row.qr_token && !input.rotate) {
        return { ok: true, data: { tableId: row.id, qrToken: row.qr_token } };
      }
      const qrToken = newQrToken();
      await queryRaw(
        `UPDATE v2.dining_tables
         SET qr_token = ${sqlLit(qrToken)}, updated_at = now()
         WHERE id = ${sqlLit(input.tableId)}::uuid
           AND property_id = ${sqlLit(input.propertyId)}::uuid`,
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
        await queryRaw(
          `UPDATE v2.dining_tables
           SET label = ${sqlLit(input.label)},
               seats = ${input.seats},
               sort_order = ${sortOrder},
               active = ${active ? "true" : "false"},
               updated_at = now()
           WHERE id = ${sqlLit(input.id)}::uuid
             AND property_id = ${sqlLit(input.propertyId)}::uuid`,
        );
        return { ok: true, data: { id: input.id } };
      }
      const id = crypto.randomUUID();
      const qrToken = newQrToken();
      await queryRaw(
        `INSERT INTO v2.dining_tables
           (id, property_id, outlet_id, label, seats, status, qr_token, sort_order, active)
         VALUES
           (${sqlLit(id)}::uuid, ${sqlLit(input.propertyId)}::uuid,
            ${sqlLit(REST_OUTLET)}::uuid, ${sqlLit(input.label)}, ${input.seats},
            'free', ${sqlLit(qrToken)}, ${sortOrder}, ${active ? "true" : "false"})
         ON CONFLICT (property_id, label) DO UPDATE
           SET seats = EXCLUDED.seats,
               sort_order = EXCLUDED.sort_order,
               active = EXCLUDED.active,
               updated_at = now()`,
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
    outletId: REST_OUTLET,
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
        }>;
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
      const props = (await queryRaw(
        `SELECT name FROM v2.properties WHERE id = ${sqlLit(table.propertyId)}::uuid LIMIT 1`,
      )) as Array<{ name: string }>;
      if (props[0]?.name) propertyName = props[0].name;
    } catch {
      /* property name optional */
    }
  }
  const propMem = store.properties.get(table.propertyId);
  if (propMem?.name) propertyName = propMem.name;

  const menu = store.menuItems
    .filter((m) => m.propertyId === table.propertyId && m.active && !m.eightySixed)
    .map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category || "restaurant",
      netPrice: m.netPrice,
      station: m.station ?? null,
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  return {
    ok: true,
    data: {
      table: { id: table.id, label: table.label, seats: table.seats },
      propertyId: table.propertyId,
      propertyName,
      menu,
    },
  };
}

/** Public guest order — opens/reuses POS check + adds item + fires KOT. */
export async function diningGuestOrder(input: {
  token: string;
  menuItemId: string;
  qty: number;
  note?: string;
  idempotencyKey: string;
}): Promise<
  | { ok: true; data: { orderId: string; tableLabel: string } }
  | { ok: false; error: string; code?: string }
> {
  const table = await findByToken(input.token);
  if (!table) return { ok: false, error: "Invalid or expired table QR", code: "QR" };

  const actor = {
    staffId: "00000000-0000-4000-8000-00000000guest",
    propertyId: table.propertyId,
    tenantId: table.propertyId,
    role: "gm" as const,
  };
  const audit = () => undefined;
  const ctx = {
    actor,
    audit,
    emit: (_e: unknown) => undefined,
  };

  store.ensurePosCatalog(table.propertyId);
  let order = store.posOrders.find(
    (o) =>
      o.propertyId === table.propertyId &&
      o.tableLabel === table.label &&
      (o.status === "open" || o.status === "fired"),
  );

  if (!order) {
    const openFn = commandHandlers.get("pos.openOrder");
    if (!openFn) return { ok: false, error: "POS open unavailable", code: "POS" };
    const opened = await openFn(
      {
        propertyId: table.propertyId,
        outletId: table.outletId ?? REST_OUTLET,
        tableLabel: table.label,
        coverCount: Math.max(1, table.seats),
        idempotencyKey: input.idempotencyKey,
      },
      ctx as never,
    );
    if (!opened.ok) {
      return {
        ok: false,
        error: opened.error ?? "Could not open check",
        code: opened.code,
      };
    }
    const openedOrder = opened.data as { id: string } | undefined;
    if (!openedOrder?.id) {
      return { ok: false, error: "Could not open check", code: "ORDER" };
    }
    order = store.posOrders.find((o) => o.id === openedOrder.id);
  }
  if (!order) return { ok: false, error: "Could not open check", code: "ORDER" };

  const addFn = commandHandlers.get("pos.addItem");
  if (!addFn) return { ok: false, error: "POS add unavailable", code: "POS" };
  const added = await addFn(
    {
      propertyId: table.propertyId,
      orderId: order.id,
      menuItemId: input.menuItemId,
      qty: input.qty,
      note: input.note,
      idempotencyKey: crypto.randomUUID(),
    },
    ctx as never,
  );
  if (!added.ok) {
    return {
      ok: false,
      error: added.error ?? "Add failed",
      code: added.code,
    };
  }

  const fireFn = commandHandlers.get("pos.fire");
  if (fireFn) {
    await fireFn(
      {
        propertyId: table.propertyId,
        orderId: order.id,
        idempotencyKey: crypto.randomUUID(),
      },
      ctx as never,
    );
  }

  return {
    ok: true,
    data: { orderId: order.id, tableLabel: table.label },
  };
}

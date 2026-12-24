/**
 * Phase 2/3 Postgres-backed commands for:
 * - Restaurant / Outlet profiles (v2.pos_outlets)
 * - POS sales history (v2.pos_orders)
 * - Inventory SKUs & append-only stock movements (v2.inventory_skus, v2.stock_movements)
 * - Suppliers (v2.suppliers)
 * - Print jobs queue with FOR UPDATE SKIP LOCKED claim (v2.print_jobs)
 * - DOT HCS 2024 assessments & Compliance Vault (v2.dot_*, v2.property_compliance_documents)
 * - Core HR leave & announcements (v2.staff_leave, v2.hr_announcements)
 *
 * All queries are parameterized ($1, $2, ...) and strictly scoped by property_id.
 */
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { permission, sellQtyInBaseUnit, type BarSellSize } from "@hos-v2/domain";
import { z } from "zod";
import { assertPermission, assertProperty, idempotencyKeySchema } from "../platform/command.js";
import { registerCommand } from "./registry.js";

function dbRequiredError() {
  return { ok: false as const, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
}

/* ── Restaurant / Outlet Profiles ────────────────────────────────────────── */

registerCommand("pos.outlets.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.pos_outlets WHERE property_id = $1::uuid AND active = true ORDER BY name ASC`,
    [input.propertyId],
  );
  return { ok: true, data: { outlets: rows } };
});

registerCommand("pos.outlets.upsert", async (raw, ctx) => {
  const input = z
    .object({
      id: z.string().uuid().optional(),
      propertyId: z.string().uuid(),
      code: z.string().min(1).max(32),
      name: z.string().min(1).max(120),
      outletType: z.enum(["restaurant", "bar", "cafe", "room_service", "banquet"]).default("restaurant"),
      logoUrl: z.string().nullable().optional(),
      address: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
      tpn: z.string().nullable().optional(),
      receiptHeader: z.string().nullable().optional(),
      receiptFooter: z.string().nullable().optional(),
      taxMode: z.enum(["gst_exclusive", "gst_inclusive", "exempt"]).default("gst_exclusive"),
      scRate: z.number().min(0).max(0.5).default(0.1),
      gstRate: z.number().min(0).max(0.5).default(0.05),
      openingHours: z.string().nullable().optional(),
      printerHost: z.string().nullable().optional(),
      printerPort: z.number().int().min(1).max(65535).optional(),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("settings", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();

  const id = input.id ?? crypto.randomUUID();
  const rows = await queryParams(
    `INSERT INTO v2.pos_outlets
       (id, property_id, code, name, outlet_type, logo_url, address, phone, tpn,
        receipt_header, receipt_footer, tax_mode, sc_rate, gst_rate, opening_hours,
        printer_host, printer_port, updated_at)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, now())
     ON CONFLICT (property_id, code) DO UPDATE SET
       name = EXCLUDED.name,
       outlet_type = EXCLUDED.outlet_type,
       logo_url = EXCLUDED.logo_url,
       address = EXCLUDED.address,
       phone = EXCLUDED.phone,
       tpn = EXCLUDED.tpn,
       receipt_header = EXCLUDED.receipt_header,
       receipt_footer = EXCLUDED.receipt_footer,
       tax_mode = EXCLUDED.tax_mode,
       sc_rate = EXCLUDED.sc_rate,
       gst_rate = EXCLUDED.gst_rate,
       opening_hours = EXCLUDED.opening_hours,
       printer_host = EXCLUDED.printer_host,
       printer_port = EXCLUDED.printer_port,
       active = true,
       updated_at = now()
     RETURNING *`,
    [
      id,
      input.propertyId,
      input.code.trim().toUpperCase(),
      input.name.trim(),
      input.outletType,
      input.logoUrl ?? null,
      input.address ?? null,
      input.phone ?? null,
      input.tpn ?? null,
      input.receiptHeader ?? null,
      input.receiptFooter ?? null,
      input.taxMode,
      input.scRate,
      input.gstRate,
      input.openingHours ?? null,
      input.printerHost ?? null,
      input.printerPort ?? 9100,
    ],
  );
  return { ok: true, data: rows[0] };
});

/* ── POS Sales Register ──────────────────────────────────────────────────── */

registerCommand("pos.sales.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      limit: z.number().int().min(1).max(500).default(100),
      offset: z.number().int().min(0).max(100_000).default(0),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT o.*,
            (SELECT count(*)::int FROM v2.pos_order_lines l
              WHERE l.order_id = o.id AND l.property_id = o.property_id AND NOT l.voided) AS line_count,
            (SELECT string_agg(DISTINCT p.tender, ' + ') FROM v2.pos_payments p
              WHERE p.order_id = o.id AND p.property_id = o.property_id) AS tenders
       FROM v2.pos_orders o
      WHERE o.property_id = $1::uuid
        AND ($2::date IS NULL OR o.business_date >= $2::date)
        AND ($3::date IS NULL OR o.business_date <= $3::date)
      ORDER BY o.created_at DESC
      LIMIT $4 OFFSET $5`,
    [input.propertyId, input.from ?? null, input.to ?? null, input.limit, input.offset],
  );
  return { ok: true, data: { orders: rows } };
});

registerCommand("pos.recent.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      query: z.string().max(80).optional(),
      limit: z.number().int().min(1).max(200).default(100),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const needle = input.query?.trim() ? `%${input.query.trim()}%` : null;
  const rows = await queryParams(
    `SELECT o.id::text, o.status, o.sale_path, o.table_label, o.invoice_no, o.business_date::text,
            o.booking_id::text, o.net_amount, o.sc_amount, o.gst_amount, o.total_amount, o.settled_at, o.created_at,
            (SELECT count(*)::int FROM v2.pos_order_lines l
              WHERE l.order_id = o.id AND l.property_id = o.property_id AND NOT l.voided) AS line_count,
            (SELECT string_agg(DISTINCT p.tender, ' + ') FROM v2.pos_payments p
              WHERE p.order_id = o.id AND p.property_id = o.property_id) AS tenders
       FROM v2.pos_orders o
      WHERE o.property_id = $1::uuid
        AND o.status IN ('settled', 'void')
        AND (
          $2::text IS NULL
          OR o.invoice_no ILIKE $2
          OR o.table_label ILIKE $2
          OR o.id::text ILIKE $2
        )
      ORDER BY COALESCE(o.settled_at, o.created_at) DESC
      LIMIT $3`,
    [input.propertyId, needle, input.limit],
  );
  return { ok: true, data: { orders: rows } };
});

registerCommand("pos.sales.get", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      orderId: z.string().uuid(),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const orders = await queryParams<{
    id: string;
    status: string;
    invoice_no: string | null;
    table_label: string | null;
    sale_path: string | null;
    business_date: string | null;
    booking_id: string | null;
    net_amount: string | number | null;
    sc_amount: string | number | null;
    gst_amount: string | number | null;
    total_amount: string | number | null;
    settled_at: string | null;
  }>(
    `SELECT id::text, status, invoice_no, table_label, sale_path, business_date::text,
            booking_id::text, net_amount, sc_amount, gst_amount, total_amount, settled_at::text
       FROM v2.pos_orders
      WHERE id = $1::uuid AND property_id = $2::uuid
      LIMIT 1`,
    [input.orderId, input.propertyId],
  );
  const order = orders[0];
  if (!order) return { ok: false, error: "Bill not found", code: "NOT_FOUND" };
  const lines = await queryParams<{
    item_name: string;
    qty: string;
    net_unit: string;
    station: string | null;
    category: string | null;
  }>(
    `SELECT l.item_name, l.qty::text, l.net_unit::text, l.station, m.category
       FROM v2.pos_order_lines l
       LEFT JOIN v2.menu_items m ON m.id = l.menu_item_id AND m.property_id = l.property_id
      WHERE l.property_id = $1::uuid AND l.order_id = $2::uuid AND NOT l.voided
      ORDER BY l.created_at ASC`,
    [input.propertyId, input.orderId],
  );
  const payments = await queryParams<{ tender: string; amount: string }>(
    `SELECT tender, amount::text
       FROM v2.pos_payments
      WHERE property_id = $1::uuid AND order_id = $2::uuid
      ORDER BY created_at ASC`,
    [input.propertyId, input.orderId],
  );
  const num = (v: string | number | null) => Number(v ?? 0) || 0;
  return {
    ok: true,
    data: {
      order: {
        id: order.id,
        status: order.status,
        invoiceNo: order.invoice_no,
        tableLabel: order.table_label,
        salePath: order.sale_path,
        businessDate: order.business_date,
        bookingId: order.booking_id,
        net: num(order.net_amount),
        sc: num(order.sc_amount),
        gst: num(order.gst_amount),
        total: num(order.total_amount),
        settledAt: order.settled_at,
        lines: lines.map((l) => ({
          name: l.item_name,
          qty: Number(l.qty) || 0,
          netUnit: Number(l.net_unit) || 0,
          station: l.station,
          category: l.category,
        })),
        payments: payments.map((p) => ({ tender: p.tender, amount: Number(p.amount) || 0 })),
      },
    },
  };
});

/** Settled guest checks for one business date, with lines + tenders (Print Studio F&B pass). */
registerCommand("pos.settledChecks.list", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      limit: z.number().int().min(1).max(200).default(100),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const orders = await queryParams<{
    id: string;
    invoice_no: string | null;
    table_label: string | null;
    channel: string | null;
    settled_at: string | null;
    net_amount: string | null;
    sc_amount: string | null;
    gst_amount: string | null;
    total_amount: string | null;
    guest_name: string | null;
    tenders: string | null;
  }>(
    `SELECT o.id::text, o.invoice_no, o.table_label, o.channel, o.settled_at::text,
            o.net_amount::text, o.sc_amount::text, o.gst_amount::text, o.total_amount::text,
            g.full_name AS guest_name,
            (SELECT string_agg(DISTINCT p.tender, ' + ') FROM v2.pos_payments p
              WHERE p.order_id = o.id AND p.property_id = o.property_id) AS tenders
       FROM v2.pos_orders o
       LEFT JOIN v2.bookings b ON b.id = o.booking_id AND b.property_id = o.property_id
       LEFT JOIN v2.guests g ON g.id = b.guest_id
      WHERE o.property_id = $1::uuid
        AND o.status = 'settled'
        AND o.business_date = $2::date
      ORDER BY o.settled_at DESC NULLS LAST
      LIMIT $3`,
    [input.propertyId, input.businessDate, input.limit],
  );
  const ids = orders.map((o) => o.id);
  const lines =
    ids.length === 0
      ? []
      : await queryParams<{ order_id: string; item_name: string; qty: string; net_unit: string }>(
          `SELECT order_id::text, item_name, qty::text, net_unit::text
             FROM v2.pos_order_lines
            WHERE property_id = $1::uuid AND order_id = ANY($2::uuid[]) AND NOT voided
            ORDER BY created_at ASC`,
          [input.propertyId, ids],
        );
  const num = (v: string | null) => Number(v ?? 0) || 0;
  return {
    ok: true,
    data: {
      checks: orders.map((o) => ({
        id: o.id,
        billNo: o.invoice_no ?? "",
        tableLabel: o.table_label ?? "",
        channel: o.channel ?? "",
        settledAt: o.settled_at,
        guestName: o.guest_name,
        tenders: o.tenders ?? "",
        net: num(o.net_amount),
        sc: num(o.sc_amount),
        bst: num(o.gst_amount),
        total: num(o.total_amount),
        lines: lines
          .filter((l) => l.order_id === o.id)
          .map((l) => ({ name: l.item_name, qty: Number(l.qty) || 0, netUnit: Number(l.net_unit) || 0 })),
      })),
    },
  };
});

/* ── Inventory SKUs & Append-Only Stock Movements ────────────────────────── */

registerCommand("inventory.skus.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertPermission(ctx.actor, permission("stock", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.inventory_skus WHERE property_id = $1::uuid AND active = true ORDER BY name ASC`,
    [input.propertyId],
  );
  return { ok: true, data: { skus: rows } };
});

registerCommand("inventory.skus.upsert", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      code: z.string().min(1).max(64),
      name: z.string().min(1).max(160),
      barcode: z.string().nullable().optional(),
      category: z.string().default("general"),
      baseUom: z.string().default("ea"),
      packUom: z.string().nullable().optional(),
      packSize: z.number().positive().nullable().optional(),
      caseSize: z.number().positive().nullable().optional(),
      pourMl: z.number().positive().nullable().optional(),
      reorderLevel: z.number().nonnegative().default(0),
      costPerBase: z.number().nonnegative().default(0),
      gstRate: z.number().min(0).max(0.5).default(0.05),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("stock", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.inventory_skus
       (property_id, code, name, barcode, category, base_uom, pack_uom, pack_size, case_size, pour_ml, reorder_level, cost_per_base, gst_rate, updated_at)
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
     ON CONFLICT (property_id, code) DO UPDATE SET
       name = EXCLUDED.name,
       barcode = EXCLUDED.barcode,
       category = EXCLUDED.category,
       base_uom = EXCLUDED.base_uom,
       pack_uom = EXCLUDED.pack_uom,
       pack_size = EXCLUDED.pack_size,
       case_size = EXCLUDED.case_size,
       pour_ml = EXCLUDED.pour_ml,
       reorder_level = EXCLUDED.reorder_level,
       cost_per_base = EXCLUDED.cost_per_base,
       gst_rate = EXCLUDED.gst_rate,
       active = true,
       updated_at = now()
     RETURNING *`,
    [
      input.propertyId,
      input.code.trim().toUpperCase(),
      input.name.trim(),
      input.barcode ?? null,
      input.category,
      input.baseUom,
      input.packUom ?? null,
      input.packSize ?? null,
      input.caseSize ?? null,
      input.pourMl ?? null,
      input.reorderLevel,
      input.costPerBase,
      input.gstRate,
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("inventory.move", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      skuId: z.string().uuid(),
      kind: z.enum(["opening", "receive", "sale", "waste", "adjust", "count", "transfer"]),
      qtyDelta: z.number().refine((n) => n !== 0, "qtyDelta cannot be zero"),
      unitCost: z.number().nonnegative().nullable().optional(),
      batchNo: z.string().nullable().optional(),
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      note: z.string().max(300).nullable().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("stock", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();

  const rows = await queryParams<{ movement_id: string; on_hand_qty: string | number }>(
    `WITH ins AS (
       INSERT INTO v2.stock_movements
         (property_id, sku_id, kind, qty_delta, unit_cost, batch_no, expiry_date, note, idempotency_key, created_by_staff_id)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::date, $8, $9, $10::uuid)
       ON CONFLICT (property_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING id, qty_delta
     )
     UPDATE v2.inventory_skus s
     SET on_hand_qty = s.on_hand_qty + ins.qty_delta, updated_at = now()
     FROM ins
     WHERE s.id = $2::uuid AND s.property_id = $1::uuid
     RETURNING ins.id AS movement_id, s.on_hand_qty`,
    [
      input.propertyId,
      input.skuId,
      input.kind,
      input.qtyDelta,
      input.unitCost ?? null,
      input.batchNo ?? null,
      input.expiryDate ?? null,
      input.note ?? null,
      input.idempotencyKey,
      /^[0-9a-f-]{36}$/i.test(ctx.actor.staffId) ? ctx.actor.staffId : null,
    ],
  );
  if (rows.length === 0) {
    return { ok: true, data: { idempotent: true } };
  }
  return {
    ok: true,
    data: { movementId: rows[0]?.movement_id, onHandQty: Number(rows[0]?.on_hand_qty ?? 0) },
  };
});

export type SoldLineInput = {
  lineId: string;
  menuItemId: string;
  qty: number;
};

export type DrainedLine = {
  lineId: string;
  skuCode: string;
  qtyDelta: number;
  idempotent: boolean;
  oversold: boolean;
};

/** Thrown inside a settle transaction so the whole settle rolls back. */
export class StockShortError extends Error {
  readonly code = "STOCK_SHORT";
  constructor(readonly shortages: Array<{ skuCode: string; name: string; needBase: number; haveBase: number }>) {
    super(
      `Bar stock short: ${shortages
        .map((s) => `${s.name} needs ${s.needBase}, shelf has ${s.haveBase}`)
        .join("; ")}. Recount or get a manager PIN override.`,
    );
  }
}

const UUID_ANY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SkuLink = {
  menu_item_id: string;
  sell_size: string | null;
  sku_id: string;
  sku_code: string;
  sku_name: string;
  pour_ml: string | number | null;
  pack_size: string | number | null;
  case_size: string | number | null;
  base_uom: string;
  on_hand_qty: string | number;
};

function asSellSize(v: string | null): BarSellSize {
  return v === "pek" || v === "bottle" || v === "case" ? v : "single";
}

function numOrNull(v: string | number | null): number | null {
  if (v == null) return null;
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : null;
}

/**
 * Atomic stock depletion for settled POS lines. Runs inside the caller's settle transaction:
 * locks every linked SKU row (ordered by id to avoid deadlocks), converts pek / bottle / case
 * into base ml with the SKU's bottle and case size, refuses short stock unless `allowOversold`
 * (manager PIN verified by the caller), and keys movements `pos_sale:<orderId>:<lineId>`.
 */
export async function drainSoldStockTx(
  q: TxQueryFn,
  input: {
    propertyId: string;
    orderId: string;
    lines: SoldLineInput[];
    staffId?: string | null;
    allowOversold: boolean;
  },
): Promise<DrainedLine[]> {
  const menuIds = [...new Set(input.lines.map((l) => l.menuItemId).filter((id) => UUID_ANY.test(id)))];
  if (menuIds.length === 0) return [];
  const ledger = await q<{ reg: string | null }>(`SELECT to_regclass('v2.inventory_skus')::text AS reg`);
  if (!ledger[0]?.reg) return [];

  const staffId = input.staffId && UUID_ANY.test(input.staffId) ? input.staffId : null;
  const links = await q<SkuLink>(
    `SELECT m.id::text AS menu_item_id, m.sell_size,
            s.id::text AS sku_id, s.code AS sku_code, s.name AS sku_name, s.pour_ml,
            s.pack_size, s.case_size, s.base_uom, s.on_hand_qty
       FROM v2.inventory_skus s
       JOIN v2.menu_items m
         ON m.property_id = s.property_id
        AND upper(m.inventory_sku_code) = upper(s.code)
      WHERE s.property_id = $1::uuid
        AND m.id = ANY($2::uuid[])
      ORDER BY s.id
      FOR UPDATE OF s`,
    [input.propertyId, menuIds],
  );
  if (links.length === 0) return [];
  const byMenu = new Map(links.map((r) => [r.menu_item_id, r]));

  type Plan = { line: SoldLineInput; link: SkuLink; baseQty: number; key: string };
  const plans: Plan[] = [];
  for (const line of input.lines) {
    const link = byMenu.get(line.menuItemId);
    if (!link) continue;
    const drained = sellQtyInBaseUnit({
      sellSize: asSellSize(link.sell_size),
      qty: line.qty,
      pourMl: numOrNull(link.pour_ml) ?? undefined,
      bottleSizeMl: link.base_uom === "ml" ? numOrNull(link.pack_size) : null,
      bottlesPerCase: numOrNull(link.case_size),
    });
    if (!drained.ok) throw new Error(`${link.sku_name}: ${drained.error}`);
    if (drained.baseQty <= 0) continue;
    plans.push({ line, link, baseQty: drained.baseQty, key: `pos_sale:${input.orderId}:${line.lineId}` });
  }
  if (plans.length === 0) return [];

  const existing = await q<{ idempotency_key: string }>(
    `SELECT idempotency_key FROM v2.stock_movements
      WHERE property_id = $1::uuid AND idempotency_key = ANY($2::text[])`,
    [input.propertyId, plans.map((p) => p.key)],
  );
  const done = new Set(existing.map((r) => r.idempotency_key));

  const needBySku = new Map<string, { link: SkuLink; need: number }>();
  for (const p of plans) {
    if (done.has(p.key)) continue;
    const cur = needBySku.get(p.link.sku_id) ?? { link: p.link, need: 0 };
    cur.need += p.baseQty;
    needBySku.set(p.link.sku_id, cur);
  }
  const shortages = [...needBySku.values()]
    .filter((x) => Number(x.link.on_hand_qty) + 1e-9 < x.need)
    .map((x) => ({
      skuCode: x.link.sku_code,
      name: x.link.sku_name,
      needBase: Math.round(x.need * 1000) / 1000,
      haveBase: Math.round(Number(x.link.on_hand_qty) * 1000) / 1000,
    }));
  if (shortages.length > 0 && !input.allowOversold) throw new StockShortError(shortages);
  const shortSkus = new Set(shortages.map((s) => s.skuCode));

  const out: DrainedLine[] = [];
  for (const p of plans) {
    const oversold = shortSkus.has(p.link.sku_code);
    if (done.has(p.key)) {
      out.push({ lineId: p.line.lineId, skuCode: p.link.sku_code, qtyDelta: -p.baseQty, idempotent: true, oversold: false });
      continue;
    }
    await q(
      `INSERT INTO v2.stock_movements
         (property_id, sku_id, kind, qty_delta, ref_type, ref_id, note, reason, oversold,
          idempotency_key, created_by_staff_id)
       VALUES ($1::uuid, $2::uuid, 'sale', $3, 'pos_order', $4::uuid, $5, 'pos_sale', $6, $7, $8::uuid)`,
      [
        input.propertyId,
        p.link.sku_id,
        -p.baseQty,
        UUID_ANY.test(input.orderId) ? input.orderId : null,
        `POS order ${input.orderId.slice(0, 8)} · ${p.line.qty} × ${asSellSize(p.link.sell_size)}`,
        oversold,
        p.key,
        staffId,
      ],
    );
    await q(
      `UPDATE v2.inventory_skus SET on_hand_qty = on_hand_qty - $3, updated_at = now()
        WHERE id = $1::uuid AND property_id = $2::uuid`,
      [p.link.sku_id, input.propertyId, p.baseQty],
    );
    out.push({ lineId: p.line.lineId, skuCode: p.link.sku_code, qtyDelta: -p.baseQty, idempotent: false, oversold });
  }
  return out;
}

registerCommand("pos.itemsSold.deplete", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      orderId: z.string().min(1).max(120),
      lines: z
        .array(
          z.object({
            lineId: z.string().min(1).max(120),
            menuItemId: z.string().uuid(),
            qty: z.number().int().min(1).max(999),
          }),
        )
        .min(1)
        .max(200),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();

  try {
    const depleted = await withSqlTransaction((q) =>
      drainSoldStockTx(q, {
        propertyId: input.propertyId,
        orderId: input.orderId,
        lines: input.lines,
        staffId: ctx.actor.staffId,
        allowOversold: false,
      }),
    );
    return { ok: true, data: { depleted } };
  } catch (e) {
    if (e instanceof StockShortError) return { ok: false, error: e.message, code: e.code };
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[pos.itemsSold.deplete]", { orderId: input.orderId, err: msg });
    return { ok: false, error: `Stock deplete failed: ${msg}`, code: "STOCK_PERSIST" };
  }
});

/* ── Print Jobs Queue (FOR UPDATE SKIP LOCKED) ───────────────────────────── */

registerCommand("print.jobs.enqueue", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      outletId: z.string().uuid().nullable().optional(),
      jobType: z.enum(["kot", "receipt", "bill", "standee", "invoice"]),
      printerTarget: z.string().default("default"),
      payloadEscpos: z.string().nullable().optional(),
      payloadHtml: z.string().nullable().optional(),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.print_jobs (property_id, outlet_id, job_type, printer_target, payload_escpos, payload_html)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
     RETURNING id, status, created_at`,
    [
      input.propertyId,
      input.outletId ?? null,
      input.jobType,
      input.printerTarget,
      input.payloadEscpos ?? null,
      input.payloadHtml ?? null,
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("print.jobs.claim", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      agentId: z.string().min(1).max(120),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `WITH next_job AS (
       SELECT id FROM v2.print_jobs
       WHERE property_id = $1::uuid AND status = 'queued'
       ORDER BY created_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     UPDATE v2.print_jobs j
     SET status = 'claimed', claimed_by = $2, claimed_at = now(), attempts = attempts + 1
     FROM next_job
     WHERE j.id = next_job.id
     RETURNING j.*`,
    [input.propertyId, input.agentId],
  );
  return { ok: true, data: { job: rows[0] ?? null } };
});

/* ── DOT HCS 2024 & Compliance Vault ─────────────────────────────────────── */

registerCommand("dot.assessments.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.dot_assessments WHERE property_id = $1::uuid ORDER BY created_at DESC`,
    [input.propertyId],
  );
  return { ok: true, data: { assessments: rows } };
});

registerCommand("dot.assessments.create", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      title: z.string().min(1).max(160),
      starRating: z.union([z.literal(3), z.literal(4)]),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.dot_assessments (property_id, title, star_rating, created_by_staff_id)
     VALUES ($1::uuid, $2, $3, $4::uuid)
     RETURNING *`,
    [
      input.propertyId,
      input.title.trim(),
      input.starRating,
      /^[0-9a-f-]{36}$/i.test(ctx.actor.staffId) ? ctx.actor.staffId : null,
    ],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("compliance.docs.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.property_compliance_documents WHERE property_id = $1::uuid ORDER BY expiry_date ASC NULLS LAST, title ASC`,
    [input.propertyId],
  );
  return { ok: true, data: { documents: rows } };
});

/* ── Core HR: Leave & Announcements ──────────────────────────────────────── */

registerCommand("hr.leave.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertPermission(ctx.actor, permission("hr", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT l.*, s.display_name AS staff_name
     FROM v2.staff_leave l
     JOIN v2.staff s ON s.id = l.staff_id
     WHERE l.property_id = $1::uuid
     ORDER BY l.created_at DESC
     LIMIT 200`,
    [input.propertyId],
  );
  return { ok: true, data: { requests: rows } };
});

registerCommand("hr.leave.request", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      staffId: z.string().uuid(),
      leaveType: z.string().min(1).max(32),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      days: z.number().positive().max(365),
      reason: z.string().max(400).optional(),
    })
    .parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `INSERT INTO v2.staff_leave (property_id, staff_id, leave_type, start_date, end_date, days, reason)
     VALUES ($1::uuid, $2::uuid, $3, $4::date, $5::date, $6, $7)
     RETURNING *`,
    [input.propertyId, input.staffId, input.leaveType, input.startDate, input.endDate, input.days, input.reason ?? null],
  );
  return { ok: true, data: rows[0] };
});

registerCommand("hr.announcements.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return dbRequiredError();
  const rows = await queryParams(
    `SELECT * FROM v2.hr_announcements WHERE property_id = $1::uuid ORDER BY created_at DESC LIMIT 50`,
    [input.propertyId],
  );
  return { ok: true, data: { announcements: rows } };
});

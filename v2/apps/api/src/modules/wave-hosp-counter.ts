/**
 * Restaurant Counter — server for the GoKora HospitalityTouchTill port (/pos).
 * Open checks are durable in v2.pos_orders / v2.pos_order_lines (hosp_check = true).
 * Every mutation: one SQL transaction, check row locked FOR UPDATE, prices from server menu.
 */
import {
  hospCanCancelLine,
  hospCanClearCheck,
  hospCanVoidLine,
  hospCheckTotals,
  hospFireableQty,
  hospTenderIssuesInvoice,
  permission,
  resolveHospTender,
  type HospLineStatus,
  type HospTenderLeg,
} from "@hos-v2/domain";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandContext,
  type CommandResult,
} from "../platform/command.js";
import { store, type MenuItemRow } from "../platform/memory-store.js";
import { hydratePosMenuFromPublicDb } from "../platform/pos-menu-hydrate.js";
import { verifyManagerPinForProperty } from "./auth-pin.js";
import { commandHandlers, registerCommand } from "./registry.js";
import { drainSoldStockTx, StockShortError } from "./wave-pos-ops.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Channel = "dine-in" | "takeaway" | "delivery";

class HospError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

type OrderRow = {
  id: string;
  property_id: string;
  status: string;
  table_id: string | null;
  table_label: string | null;
  channel: string;
  covers: number;
  booking_id: string | null;
  created_at: string;
  updated_at: string;
};

type LineRow = {
  id: string;
  menu_item_id: string | null;
  item_name: string;
  station: string;
  qty: string | number;
  net_unit: string | number;
  fired_qty: string | number;
  note: string | null;
  line_status: HospLineStatus;
  source: string;
};

export type HospLineDto = {
  id: string;
  name: string;
  qty: number;
  priceNu: number;
  firedQty: number;
  note: string;
  menuItemId: string | null;
  lineStatus: HospLineStatus;
  station: string;
};

export type HospCheckDto = {
  id: string;
  tableId: string | null;
  tableName: string;
  channel: Channel;
  covers: number;
  servicePct: number;
  netNu: number;
  scNu: number;
  gstNu: number;
  dueNu: number;
  bookingId: string | null;
  openedAt: string;
  lines: HospLineDto[];
};

export type HospSlip = {
  kind: "kot" | "bot";
  station: string;
  tableName: string;
  kotNo: string;
  items: Array<{ name: string; qty: number; note?: string }>;
  shopName: string;
  orderSource: "counter" | "qr" | "takeaway" | "delivery";
  reprint: boolean;
  tag?: "VOID";
};

function staffUuid(ctx: CommandContext): string | null {
  return UUID_RE.test(ctx.actor.staffId) ? ctx.actor.staffId : null;
}

function n(v: string | number | null | undefined): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function asChannel(v: string): Channel {
  return v === "takeaway" || v === "delivery" ? v : "dine-in";
}

function lineMath(l: LineRow) {
  return {
    qty: n(l.qty),
    netUnit: n(l.net_unit),
    firedQty: n(l.fired_qty),
    lineStatus: l.line_status,
  };
}

function dbGate(): CommandResult<never> | null {
  const gate = requireDb();
  if (!gate.ok) {
    return {
      ok: false,
      error: "Restaurant Counter needs the database — API is running without DATABASE_URL",
      code: "DATABASE_REQUIRED",
    };
  }
  return null;
}

function gateWrite(ctx: CommandContext, propertyId: string): CommandResult<never> | null {
  return (
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, propertyId) ??
    dbGate()
  );
}

function failure(e: unknown, scope: string): CommandResult<never> {
  if (e instanceof HospError) return { ok: false, error: e.message, code: e.code };
  if (e instanceof StockShortError) return { ok: false, error: e.message, code: e.code };
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`[hosp-counter] ${scope}`, msg);
  return { ok: false, error: `${scope} failed: ${msg}`, code: "HOSP_PERSIST" };
}

async function ensureMenu(propertyId: string, menuItemId?: string): Promise<void> {
  store.ensurePosCatalog(propertyId);
  await hydratePosMenuFromPublicDb(propertyId);
  if (!menuItemId) return;
  const hit = store.menuItems.find(
    (m) => m.id === menuItemId && m.propertyId === propertyId && m.active,
  );
  if (!hit) await hydratePosMenuFromPublicDb(propertyId, { force: true });
}

function menuItem(propertyId: string, menuItemId: string): MenuItemRow | null {
  return (
    store.menuItems.find(
      (m) => m.id === menuItemId && m.propertyId === propertyId && m.active,
    ) ?? null
  );
}

async function shopNameFor(q: TxQueryFn, propertyId: string): Promise<string> {
  const mem = store.properties.get(propertyId)?.name;
  if (mem) return mem;
  const rows = await q<{ name: string }>(
    `SELECT name FROM v2.properties WHERE id = $1::uuid LIMIT 1`,
    [propertyId],
  );
  return rows[0]?.name ?? "Restaurant";
}

async function lockCheck(
  q: TxQueryFn,
  propertyId: string,
  checkId: string,
): Promise<OrderRow> {
  const rows = await q<OrderRow>(
    `SELECT id::text, property_id::text, status, table_id::text, table_label, channel, covers,
            booking_id::text, created_at::text, updated_at::text
     FROM v2.pos_orders
     WHERE id = $1::uuid AND property_id = $2::uuid AND hosp_check
     FOR UPDATE`,
    [checkId, propertyId],
  );
  const row = rows[0];
  if (!row) throw new HospError("Check not found", "CHECK");
  if (row.status !== "open" && row.status !== "fired") {
    throw new HospError(`Check is ${row.status}`, "CHECK_CLOSED");
  }
  return row;
}

async function linesOf(q: TxQueryFn, propertyId: string, checkId: string): Promise<LineRow[]> {
  return q<LineRow>(
    `SELECT id::text, menu_item_id::text, item_name, station, qty, net_unit, fired_qty, note,
            line_status, source
     FROM v2.pos_order_lines
     WHERE order_id = $1::uuid AND property_id = $2::uuid
     ORDER BY created_at, id`,
    [checkId, propertyId],
  );
}

async function touchCheck(q: TxQueryFn, propertyId: string, checkId: string): Promise<void> {
  const lines = await linesOf(q, propertyId, checkId);
  const totals = hospCheckTotals(lines.map(lineMath));
  await q(
    `UPDATE v2.pos_orders
     SET net_amount = $3, sc_amount = $4, gst_amount = $5, total_amount = $6,
         version = version + 1, updated_at = now()
     WHERE id = $1::uuid AND property_id = $2::uuid`,
    [checkId, propertyId, totals.net, totals.sc, totals.bst, totals.total],
  );
}

function toCheckDto(o: OrderRow, lines: LineRow[]): HospCheckDto {
  const live = lines.filter(
    (l) => l.line_status === "approved" || l.line_status === "pending",
  );
  const totals = hospCheckTotals(lines.map(lineMath));
  return {
    id: o.id,
    tableId: o.table_id,
    tableName: o.table_label ?? "",
    channel: asChannel(o.channel),
    covers: n(o.covers) || 1,
    servicePct: 10,
    netNu: totals.net,
    scNu: totals.sc,
    gstNu: totals.bst,
    dueNu: totals.total,
    bookingId: o.booking_id,
    openedAt: o.created_at,
    lines: live.map((l) => ({
      id: l.id,
      name: l.item_name,
      qty: n(l.qty),
      priceNu: n(l.net_unit),
      firedQty: n(l.fired_qty),
      note: l.note ?? "",
      menuItemId: l.menu_item_id,
      lineStatus: l.line_status,
      station: l.station,
    })),
  };
}

async function nextKotNo(q: TxQueryFn, propertyId: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const seq = await q<{ last_value: string | number }>(
    `INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
     VALUES ($1::uuid, 'KOT', $2, 1)
     ON CONFLICT (property_id, kind, year) DO UPDATE
       SET last_value = v2.property_sequences.last_value + 1
     RETURNING last_value`,
    [propertyId, year],
  );
  return `KOT-${String(n(seq[0]?.last_value)).padStart(4, "0")}`;
}

function orderSourceFor(o: OrderRow, lines: LineRow[]): HospSlip["orderSource"] {
  if (o.channel === "takeaway") return "takeaway";
  if (o.channel === "delivery") return "delivery";
  return lines.some((l) => l.source === "qr") ? "qr" : "counter";
}

/** Group fired items into kitchen (KOT) / bar (BOT) slips and persist kot_tickets. */
async function writeSlips(
  q: TxQueryFn,
  args: {
    propertyId: string;
    order: OrderRow;
    shopName: string;
    items: Array<{ line: LineRow; qty: number }>;
    reprint: boolean;
    tag?: "VOID";
    allLines: LineRow[];
  },
): Promise<HospSlip[]> {
  const byStation = new Map<string, Array<{ line: LineRow; qty: number }>>();
  for (const it of args.items) {
    const st = it.line.station === "bar" ? "bar" : it.line.station || "kitchen";
    const list = byStation.get(st) ?? [];
    list.push(it);
    byStation.set(st, list);
  }
  const slips: HospSlip[] = [];
  const tableName = args.order.table_label || "Counter";
  for (const [station, items] of byStation) {
    const kotNo = await nextKotNo(q, args.propertyId);
    const payload = items.map((it) => ({
      menuItemId: it.line.menu_item_id,
      name: args.tag ? `VOID ${it.line.item_name}` : it.line.item_name,
      qty: it.qty,
      note: it.line.note ?? undefined,
    }));
    const ticketId = crypto.randomUUID();
    await q(
      `INSERT INTO v2.kot_tickets (id, property_id, order_id, kot_no, station, table_label, status, items)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::jsonb)`,
      [
        ticketId,
        args.propertyId,
        args.order.id,
        kotNo,
        station,
        tableName,
        args.tag ? "cancelled" : "preparing",
        JSON.stringify(payload),
      ],
    );
    if (!args.reprint && !args.tag) {
      store.kotTickets.push({
        id: ticketId,
        propertyId: args.propertyId,
        orderId: args.order.id,
        ticketNo: kotNo,
        station,
        status: "preparing",
        tableLabel: tableName,
        createdAt: Date.now(),
        lines: payload.map((p) => ({
          menuItemId: p.menuItemId ?? "",
          name: p.name,
          qty: p.qty,
          note: p.note,
        })),
      });
    }
    slips.push({
      kind: station === "bar" ? "bot" : "kot",
      station,
      tableName,
      kotNo,
      items: payload.map((p) => ({ name: p.name, qty: p.qty, note: p.note })),
      shopName: args.shopName,
      orderSource: orderSourceFor(args.order, args.allLines),
      reprint: args.reprint,
      tag: args.tag,
    });
  }
  return slips;
}

// ─── Floor ──────────────────────────────────────────────────────────────────

type TableRow = {
  id: string;
  label: string;
  seats: number;
  status: string;
  qr_token: string | null;
  area: string | null;
  service_call_kind: string | null;
  service_call_at: string | null;
  bill_requested_at: string | null;
};

registerCommand("hosp.floor", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await ensureMenu(input.propertyId);
    const [tables, orders, lines, paid, shopName, guestIds] = await Promise.all([
      queryParams<TableRow>(
        `SELECT id::text, label, seats, status, qr_token, area, service_call_kind,
                service_call_at::text, bill_requested_at::text
         FROM v2.dining_tables
         WHERE property_id = $1::uuid AND coalesce(active, true)
         ORDER BY sort_order, label`,
        [input.propertyId],
      ),
      queryParams<OrderRow>(
        `SELECT id::text, property_id::text, status, table_id::text, table_label, channel, covers,
                booking_id::text, created_at::text, updated_at::text
         FROM v2.pos_orders
         WHERE property_id = $1::uuid AND hosp_check AND status IN ('open', 'fired')
         ORDER BY created_at`,
        [input.propertyId],
      ),
      queryParams<LineRow & { order_id: string }>(
        `SELECT l.id::text, l.order_id::text, l.menu_item_id::text, l.item_name, l.station, l.qty,
                l.net_unit, l.fired_qty, l.note, l.line_status, l.source
         FROM v2.pos_order_lines l
         JOIN v2.pos_orders o ON o.id = l.order_id
         WHERE l.property_id = $1::uuid AND o.property_id = $1::uuid
           AND o.hosp_check AND o.status IN ('open', 'fired')
         ORDER BY l.created_at, l.id`,
        [input.propertyId],
      ),
      queryParams<{ paid: string | number | null }>(
        `SELECT coalesce(sum(total_amount), 0) AS paid
         FROM v2.pos_orders
         WHERE property_id = $1::uuid AND hosp_check AND status = 'settled'
           AND settled_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Thimphu') AT TIME ZONE 'Asia/Thimphu')`,
        [input.propertyId],
      ),
      shopNameFor(queryParams, input.propertyId),
      guestOrderableIds(input.propertyId),
    ]);

    const linesByOrder = new Map<string, LineRow[]>();
    for (const l of lines) {
      const list = linesByOrder.get(l.order_id) ?? [];
      list.push(l);
      linesByOrder.set(l.order_id, list);
    }
    const checks = orders.map((o) => toCheckDto(o, linesByOrder.get(o.id) ?? []));
    const checkByTable = new Map(checks.filter((c) => c.tableId).map((c) => [c.tableId!, c]));
    const now = Date.now();

    return {
      ok: true,
      data: {
        shopName,
        paidToday: n(paid[0]?.paid),
        tables: tables.map((t) => {
          const c = checkByTable.get(t.id);
          const openedAt = c ? Date.parse(c.openedAt) : NaN;
          const svcAt = t.service_call_at ? Date.parse(t.service_call_at) : 0;
          return {
            id: t.id,
            name: t.label,
            seats: n(t.seats) || 2,
            area: t.area || "Floor",
            status: t.bill_requested_at && c ? "bill" : c ? "occupied" : "free",
            qrToken: t.qr_token,
            checkId: c?.id ?? null,
            dueNu: c?.dueNu ?? 0,
            pendingCount: c ? c.lines.filter((l) => l.lineStatus === "pending").length : 0,
            unfiredCount: c
              ? c.lines.filter((l) => l.lineStatus === "approved" && l.qty > l.firedQty).length
              : 0,
            openedAt: c?.openedAt ?? null,
            elapsedSec: Number.isFinite(openedAt) ? Math.max(0, Math.floor((now - openedAt) / 1000)) : 0,
            serviceCall:
              t.service_call_kind && svcAt > 0
                ? { kind: t.service_call_kind === "water" ? "water" : "waiter", at: svcAt }
                : null,
          };
        }),
        menu: store.menuItems
          .filter((m) => m.propertyId === input.propertyId && m.active)
          .map((m) => ({
            id: m.id,
            name: m.name,
            nameDz: "",
            priceNu: m.netPrice,
            available: !m.eightySixed,
            sellOnline: guestIds.has(m.id),
            station: m.station || "kitchen",
            category: m.category || "restaurant",
            imageUrl: null,
          })),
        openChecks: checks,
      },
    };
  } catch (e) {
    return failure(e, "Floor");
  }
});

/** Cheap fingerprint — desk pulls the full floor only when this changes. */
registerCommand("hosp.pulse", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    const rows = await queryParams<{ fp: string; pending: string | number }>(
      `SELECT concat_ws('|',
                (SELECT count(*) FROM v2.pos_orders WHERE property_id = $1::uuid AND hosp_check AND status IN ('open','fired')),
                (SELECT max(updated_at)::text FROM v2.pos_orders WHERE property_id = $1::uuid AND hosp_check),
                (SELECT max(greatest(service_call_at, bill_requested_at))::text FROM v2.dining_tables WHERE property_id = $1::uuid)
              ) AS fp,
              (SELECT count(*) FROM v2.pos_order_lines l JOIN v2.pos_orders o ON o.id = l.order_id
                WHERE l.property_id = $1::uuid AND o.hosp_check AND o.status IN ('open','fired')
                  AND l.line_status = 'pending') AS pending`,
      [input.propertyId],
    );
    return { ok: true, data: { pulse: rows[0]?.fp ?? "", pendingTotal: n(rows[0]?.pending) } };
  } catch (e) {
    return failure(e, "Pulse");
  }
});

// ─── Open check ─────────────────────────────────────────────────────────────

async function openCheckTx(
  q: TxQueryFn,
  args: {
    propertyId: string;
    tableId: string | null;
    channel: Channel;
    covers: number;
    bookingId: string | null;
    idempotencyKey: string;
    staffId: string | null;
  },
): Promise<string> {
  const replay = await q<{ id: string }>(
    `SELECT id::text FROM v2.pos_orders WHERE property_id = $1::uuid AND idempotency_key = $2 LIMIT 1`,
    [args.propertyId, args.idempotencyKey],
  );
  if (replay[0]) return replay[0].id;

  let label = args.channel === "takeaway" ? "Takeaway" : args.channel === "delivery" ? "Delivery" : "Counter";
  if (args.tableId) {
    const t = await q<{ id: string; label: string }>(
      `SELECT id::text, label FROM v2.dining_tables
       WHERE id = $1::uuid AND property_id = $2::uuid AND coalesce(active, true)
       FOR UPDATE`,
      [args.tableId, args.propertyId],
    );
    if (!t[0]) throw new HospError("Table not found", "TABLE");
    label = t[0].label;
    const running = await q<{ id: string }>(
      `SELECT id::text FROM v2.pos_orders
       WHERE property_id = $1::uuid AND table_id = $2::uuid AND hosp_check AND status IN ('open','fired')
       LIMIT 1`,
      [args.propertyId, args.tableId],
    );
    if (running[0]) return running[0].id;
  }
  const prop = store.ensureDemoProperty(args.propertyId);
  const id = crypto.randomUUID();
  await q(
    `INSERT INTO v2.pos_orders
       (id, property_id, status, table_id, booking_id, business_date, sale_path, table_label,
        covers, opened_by_staff_id, idempotency_key, hosp_check, channel)
     VALUES ($1::uuid, $2::uuid, 'open', $3::uuid, $4::uuid, $5::date, $6, $7,
             $8, $9::uuid, $10, true, $11)`,
    [
      id,
      args.propertyId,
      args.tableId,
      args.bookingId,
      prop.currentBusinessDate,
      args.tableId ? "table" : "counter",
      label,
      args.covers,
      args.staffId,
      args.idempotencyKey,
      args.channel,
    ],
  );
  if (args.tableId) {
    await q(
      `UPDATE v2.dining_tables SET status = 'seated', updated_at = now()
       WHERE id = $1::uuid AND property_id = $2::uuid`,
      [args.tableId, args.propertyId],
    );
  }
  return id;
}

registerCommand("hosp.openCheck", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      tableId: z.string().uuid().nullable().optional(),
      channel: z.enum(["dine-in", "takeaway", "delivery"]).default("dine-in"),
      covers: z.number().int().min(1).max(200).default(1),
      bookingId: z.string().uuid().nullable().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    const checkId = await withSqlTransaction((q) =>
      openCheckTx(q, {
        propertyId: input.propertyId,
        tableId: input.tableId ?? null,
        channel: input.channel,
        covers: input.covers,
        bookingId: input.bookingId ?? null,
        idempotencyKey: input.idempotencyKey,
        staffId: staffUuid(ctx),
      }),
    );
    return { ok: true, data: { checkId } };
  } catch (e) {
    return failure(e, "Open check");
  }
});

// ─── Lines ──────────────────────────────────────────────────────────────────

async function insertLineTx(
  q: TxQueryFn,
  args: {
    propertyId: string;
    checkId: string;
    menu: MenuItemRow;
    qty: number;
    note: string;
    lineStatus: "approved" | "pending";
    source: "counter" | "qr";
    guestPhone: string | null;
    idempotencyKey: string;
  },
): Promise<string> {
  const replay = await q<{ id: string }>(
    `SELECT id::text FROM v2.pos_order_lines WHERE property_id = $1::uuid AND idempotency_key = $2 LIMIT 1`,
    [args.propertyId, args.idempotencyKey],
  );
  if (replay[0]) return replay[0].id;
  const id = crypto.randomUUID();
  const lineNet = Math.round(args.menu.netPrice * args.qty * 100) / 100;
  await q(
    `INSERT INTO v2.pos_order_lines
       (id, property_id, order_id, menu_item_id, item_name, sell_size, station, qty, net_unit, line_net,
        note, line_status, source, guest_phone, idempotency_key)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      id,
      args.propertyId,
      args.checkId,
      UUID_RE.test(args.menu.id) ? args.menu.id : null,
      args.menu.name,
      args.menu.sellSize ?? null,
      args.menu.station || "kitchen",
      args.qty,
      args.menu.netPrice,
      lineNet,
      args.note || null,
      args.lineStatus,
      args.source,
      args.guestPhone,
      args.idempotencyKey,
    ],
  );
  return id;
}

function priceableMenu(propertyId: string, menuItemId: string): MenuItemRow {
  const m = menuItem(propertyId, menuItemId);
  if (!m) throw new HospError("Menu item not found", "MENU");
  if (m.eightySixed) throw new HospError(`${m.name} is 86'd`, "EIGHTY_SIX");
  if (!(m.netPrice >= 0) || !Number.isFinite(m.netPrice)) {
    throw new HospError("Menu item has no server price", "POS_PRICE");
  }
  return m;
}

registerCommand("hosp.addLine", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      menuItemId: z.string().min(1).max(120),
      qty: z.number().int().min(1).max(999),
      note: z.string().max(200).default(""),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await ensureMenu(input.propertyId, input.menuItemId);
    const menu = priceableMenu(input.propertyId, input.menuItemId);
    const lineId = await withSqlTransaction(async (q) => {
      await lockCheck(q, input.propertyId, input.checkId);
      const id = await insertLineTx(q, {
        propertyId: input.propertyId,
        checkId: input.checkId,
        menu,
        qty: input.qty,
        note: input.note.trim(),
        lineStatus: "approved",
        source: "counter",
        guestPhone: null,
        idempotencyKey: input.idempotencyKey,
      });
      await touchCheck(q, input.propertyId, input.checkId);
      return id;
    });
    return { ok: true, data: { lineId, priceSource: "server_menu" } };
  } catch (e) {
    return failure(e, "Add dish");
  }
});

function findLine(lines: LineRow[], lineId: string): LineRow {
  const l = lines.find((x) => x.id === lineId);
  if (!l) throw new HospError("Line not found", "LINE");
  return l;
}

registerCommand("hosp.changeLine", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      lineId: z.string().uuid(),
      menuItemId: z.string().min(1).max(120),
      qty: z.number().int().min(1).max(999),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await ensureMenu(input.propertyId, input.menuItemId);
    const menu = priceableMenu(input.propertyId, input.menuItemId);
    const newLineId = await withSqlTransaction(async (q) => {
      await lockCheck(q, input.propertyId, input.checkId);
      const lines = await linesOf(q, input.propertyId, input.checkId);
      const replay = await q<{ id: string }>(
        `SELECT id::text FROM v2.pos_order_lines WHERE property_id = $1::uuid AND idempotency_key = $2 LIMIT 1`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) return replay[0].id;
      const line = findLine(lines, input.lineId);
      if (!hospCanCancelLine(lineMath(line))) {
        throw new HospError(
          "Already sent to kitchen — use Void (owner PIN) instead of Change",
          "LINE_FIRED",
        );
      }
      const id = await insertLineTx(q, {
        propertyId: input.propertyId,
        checkId: input.checkId,
        menu,
        qty: input.qty,
        note: line.note ?? "",
        lineStatus: "approved",
        source: line.source === "qr" ? "qr" : "counter",
        guestPhone: null,
        idempotencyKey: input.idempotencyKey,
      });
      await q(
        `UPDATE v2.pos_order_lines SET line_status = 'changed', replaced_by_line_id = $3::uuid
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [line.id, input.propertyId, id],
      );
      await touchCheck(q, input.propertyId, input.checkId);
      return id;
    });
    return { ok: true, data: { newLineId, printed: false } };
  } catch (e) {
    return failure(e, "Change dish");
  }
});

registerCommand("hosp.cancelLine", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      lineId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await withSqlTransaction(async (q) => {
      await lockCheck(q, input.propertyId, input.checkId);
      const line = findLine(await linesOf(q, input.propertyId, input.checkId), input.lineId);
      if (line.line_status === "cancelled") return;
      if (!hospCanCancelLine(lineMath(line))) {
        throw new HospError("Already sent to kitchen — Void needs owner PIN", "LINE_FIRED");
      }
      await q(
        `UPDATE v2.pos_order_lines SET line_status = 'cancelled'
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [line.id, input.propertyId],
      );
      await touchCheck(q, input.propertyId, input.checkId);
    });
    return { ok: true, data: { lineId: input.lineId } };
  } catch (e) {
    return failure(e, "Cancel dish");
  }
});

registerCommand("hosp.voidLine", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      lineId: z.string().uuid(),
      ownerPin: z.string().min(4).max(8),
      reason: z.string().max(200).default("Void after fire"),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  const pin = await verifyManagerPinForProperty(input.propertyId, input.ownerPin);
  if (!pin.ok) return { ok: false, error: pin.error, code: "PIN" };
  try {
    const slips = await withSqlTransaction(async (q) => {
      const order = await lockCheck(q, input.propertyId, input.checkId);
      const lines = await linesOf(q, input.propertyId, input.checkId);
      const line = findLine(lines, input.lineId);
      if (line.line_status === "voided") return [];
      if (!hospCanVoidLine(lineMath(line))) {
        throw new HospError("Only dishes already sent to kitchen need Void — use Cancel", "LINE_UNFIRED");
      }
      await q(
        `UPDATE v2.pos_order_lines
         SET line_status = 'voided', voided = true, void_reason = $3,
             voided_by_staff_id = $4::uuid, voided_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [line.id, input.propertyId, input.reason, staffUuid(ctx)],
      );
      const out = await writeSlips(q, {
        propertyId: input.propertyId,
        order,
        shopName: await shopNameFor(q, input.propertyId),
        items: [{ line, qty: n(line.fired_qty) }],
        reprint: true,
        tag: "VOID",
        allLines: lines,
      });
      await touchCheck(q, input.propertyId, input.checkId);
      return out;
    });
    ctx.audit({
      action: "hosp.voidLine",
      entityType: "pos_order_line",
      entityId: input.lineId,
      reason: input.reason,
    });
    return { ok: true, data: { printed: slips.length > 0, slips } };
  } catch (e) {
    return failure(e, "Void dish");
  }
});

registerCommand("hosp.review", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      approvals: z
        .array(z.object({ lineId: z.string().uuid(), decision: z.enum(["approve", "reject"]) }))
        .min(1)
        .max(100),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await withSqlTransaction(async (q) => {
      await lockCheck(q, input.propertyId, input.checkId);
      for (const a of input.approvals) {
        await q(
          `UPDATE v2.pos_order_lines SET line_status = $4
           WHERE id = $1::uuid AND property_id = $2::uuid AND order_id = $3::uuid AND line_status = 'pending'`,
          [a.lineId, input.propertyId, input.checkId, a.decision === "approve" ? "approved" : "rejected"],
        );
      }
      await touchCheck(q, input.propertyId, input.checkId);
    });
    return { ok: true, data: { autoRejected: [] as string[] } };
  } catch (e) {
    return failure(e, "Review QR order");
  }
});

// ─── Fire / reprint / clear / move ──────────────────────────────────────────

async function fireTx(
  q: TxQueryFn,
  propertyId: string,
  checkId: string,
): Promise<{ slips: HospSlip[]; fired: Array<{ lineId: string; menuItemId: string | null; qty: number }> }> {
  const order = await lockCheck(q, propertyId, checkId);
  const lines = await linesOf(q, propertyId, checkId);
  const items = lines
    .map((line) => ({ line, qty: hospFireableQty(lineMath(line)) }))
    .filter((it) => it.qty > 0);
  if (items.length === 0) throw new HospError("No new dishes to fire", "EMPTY");
  for (const it of items) {
    await q(
      `UPDATE v2.pos_order_lines SET fired_qty = qty, kot_fired_at = now()
       WHERE id = $1::uuid AND property_id = $2::uuid`,
      [it.line.id, propertyId],
    );
  }
  const slips = await writeSlips(q, {
    propertyId,
    order,
    shopName: await shopNameFor(q, propertyId),
    items,
    reprint: false,
    allLines: lines,
  });
  await q(
    `UPDATE v2.pos_orders SET status = 'fired' WHERE id = $1::uuid AND property_id = $2::uuid`,
    [checkId, propertyId],
  );
  await touchCheck(q, propertyId, checkId);
  return {
    slips,
    fired: items.map((it) => ({
      lineId: it.line.id,
      menuItemId: it.line.menu_item_id,
      qty: it.qty,
    })),
  };
}

registerCommand("hosp.fire", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    const out = await withSqlTransaction((q) => fireTx(q, input.propertyId, input.checkId));
    ctx.emit({
      type: "pos.fired",
      aggregateType: "pos_order",
      aggregateId: input.checkId,
      payload: { kotNos: out.slips.map((s) => s.kotNo) },
    });
    return { ok: true, data: { jobIds: out.slips.map((s) => s.kotNo), slips: out.slips, fired: out.fired } };
  } catch (e) {
    return failure(e, "Fire");
  }
});

registerCommand("hosp.reprintKot", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    const slips = await withSqlTransaction(async (q) => {
      const order = await lockCheck(q, input.propertyId, input.checkId);
      const lines = await linesOf(q, input.propertyId, input.checkId);
      const items = lines
        .filter((l) => l.line_status === "approved" && n(l.fired_qty) > 0)
        .map((line) => ({ line, qty: n(line.fired_qty) }));
      if (items.length === 0) return [];
      return writeSlips(q, {
        propertyId: input.propertyId,
        order,
        shopName: await shopNameFor(q, input.propertyId),
        items,
        reprint: true,
        allLines: lines,
      });
    });
    return { ok: true, data: { jobIds: slips.map((s) => s.kotNo), slips } };
  } catch (e) {
    return failure(e, "Reprint KOT");
  }
});

registerCommand("hosp.clear", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await withSqlTransaction(async (q) => {
      const order = await lockCheck(q, input.propertyId, input.checkId);
      const lines = await linesOf(q, input.propertyId, input.checkId);
      if (!hospCanClearCheck(lines.map(lineMath))) {
        throw new HospError("Dishes already fired — void them with owner PIN first", "CHECK_FIRED");
      }
      await q(
        `UPDATE v2.pos_order_lines SET line_status = 'cancelled'
         WHERE order_id = $1::uuid AND property_id = $2::uuid AND line_status IN ('approved','pending')`,
        [input.checkId, input.propertyId],
      );
      await q(
        `UPDATE v2.pos_orders
         SET status = 'void', void_reason = 'Cleared before fire', voided_by_staff_id = $3::uuid,
             version = version + 1, updated_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.checkId, input.propertyId, staffUuid(ctx)],
      );
      if (order.table_id) {
        await q(
          `UPDATE v2.dining_tables SET status = 'free', bill_requested_at = NULL, updated_at = now()
           WHERE id = $1::uuid AND property_id = $2::uuid`,
          [order.table_id, input.propertyId],
        );
      }
    });
    return { ok: true, data: { checkId: input.checkId } };
  } catch (e) {
    return failure(e, "Clear check");
  }
});

registerCommand("hosp.moveTable", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      toTableId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    const moved = await withSqlTransaction(async (q) => {
      const order = await lockCheck(q, input.propertyId, input.checkId);
      if (order.table_id === input.toTableId) {
        return { tableId: input.toTableId, tableName: order.table_label ?? "" };
      }
      const t = await q<{ id: string; label: string }>(
        `SELECT id::text, label FROM v2.dining_tables
         WHERE id = $1::uuid AND property_id = $2::uuid AND coalesce(active, true)
         FOR UPDATE`,
        [input.toTableId, input.propertyId],
      );
      if (!t[0]) throw new HospError("Table not found", "TABLE");
      const busy = await q<{ id: string }>(
        `SELECT id::text FROM v2.pos_orders
         WHERE property_id = $1::uuid AND table_id = $2::uuid AND hosp_check AND status IN ('open','fired')
         LIMIT 1`,
        [input.propertyId, input.toTableId],
      );
      if (busy[0]) throw new HospError(`Table ${t[0].label} already has a running check`, "TABLE_BUSY");
      await q(
        `UPDATE v2.pos_orders
         SET table_id = $3::uuid, table_label = $4, sale_path = 'table', channel = 'dine-in',
             version = version + 1, updated_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.checkId, input.propertyId, input.toTableId, t[0].label],
      );
      await q(
        `UPDATE v2.kot_tickets SET table_label = $3
         WHERE order_id = $1::uuid AND property_id = $2::uuid`,
        [input.checkId, input.propertyId, t[0].label],
      );
      if (order.table_id) {
        await q(
          `UPDATE v2.dining_tables SET status = 'free', bill_requested_at = NULL, updated_at = now()
           WHERE id = $1::uuid AND property_id = $2::uuid`,
          [order.table_id, input.propertyId],
        );
      }
      await q(
        `UPDATE v2.dining_tables SET status = 'seated', updated_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.toTableId, input.propertyId],
      );
      for (const k of store.kotTickets) {
        if (k.orderId === input.checkId && k.propertyId === input.propertyId) k.tableLabel = t[0].label;
      }
      return { tableId: input.toTableId, tableName: t[0].label };
    });
    return { ok: true, data: moved };
  } catch (e) {
    return failure(e, "Change table");
  }
});

registerCommand("hosp.ackService", async (raw, ctx) => {
  const input = z
    .object({ propertyId: z.string().uuid(), tableId: z.string().uuid() })
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    await queryParams(
      `UPDATE v2.dining_tables SET service_call_kind = NULL, service_call_at = NULL
       WHERE id = $1::uuid AND property_id = $2::uuid AND service_call_at IS NOT NULL`,
      [input.tableId, input.propertyId],
    );
    return { ok: true, data: { tableId: input.tableId } };
  } catch (e) {
    return failure(e, "Ack service call");
  }
});

// ─── Credit customers (city ledger by name) ────────────────────────────────

registerCommand("hosp.parties", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;
  try {
    const rows = await queryParams<{ name: string; outstanding: string | number }>(
      `SELECT external_ref AS name, sum(amount) AS outstanding
       FROM v2.pos_payments
       WHERE property_id = $1::uuid AND tender = 'city_ledger' AND external_ref IS NOT NULL
       GROUP BY external_ref
       ORDER BY max(created_at) DESC
       LIMIT 200`,
      [input.propertyId],
    );
    return {
      ok: true,
      data: {
        parties: rows.map((r) => ({
          id: r.name,
          name: r.name,
          mobile: "",
          outstandingNu: n(r.outstanding),
        })),
      },
    };
  } catch (e) {
    return failure(e, "Credit customers");
  }
});

// ─── Tender ─────────────────────────────────────────────────────────────────

type TenderOut = {
  checkId: string;
  invNo: string | null;
  dueNu: number;
  netNu: number;
  scNu: number;
  gstNu: number;
  changeNu: number;
  shopName: string;
  tableName: string;
  channel: Channel;
  legs: Array<{ tender: string; amount: number }>;
  lines: Array<{ name: string; qty: number; priceNu: number }>;
  folioId: string | null;
  sold: Array<{ menuItemId: string; qty: number }>;
  replay: boolean;
};

registerCommand("hosp.tender", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      checkId: z.string().uuid(),
      mop: z.enum(["cash", "qr", "card", "credit", "room", "split"]),
      cashGivenNu: z.number().nonnegative().optional(),
      journal: z.string().max(80).optional(),
      partyName: z.string().max(120).optional(),
      bookingId: z.string().uuid().optional(),
      managerPin: z.string().max(8).optional(),
      stockOverridePin: z.string().max(8).optional(),
      splits: z
        .array(
          z.object({
            mop: z.enum(["cash", "qr", "card", "credit"]),
            amountNu: z.number().positive(),
            journal: z.string().max(80).optional(),
          }),
        )
        .max(8)
        .optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gateWrite(ctx, input.propertyId);
  if (denied) return denied;

  const hasCredit =
    input.mop === "credit" || (input.splits ?? []).some((s) => s.mop === "credit");
  if (hasCredit) {
    if (!input.partyName?.trim()) {
      return { ok: false, error: "Pick or type the credit customer name", code: "PARTY" };
    }
    const pin = await verifyManagerPinForProperty(input.propertyId, input.managerPin ?? "");
    if (!pin.ok) return { ok: false, error: "Manager PIN required for credit", code: "PIN" };
  }
  let allowOversold = false;
  if (input.stockOverridePin) {
    const pin = await verifyManagerPinForProperty(input.propertyId, input.stockOverridePin);
    if (!pin.ok) return { ok: false, error: "Manager PIN not accepted for stock override", code: "PIN" };
    allowOversold = true;
  }

  try {
    const out = await withSqlTransaction(async (q): Promise<TenderOut> => {
      const prior = await q<{ order_id: string }>(
        `SELECT order_id::text FROM v2.pos_payments
         WHERE property_id = $1::uuid AND idempotency_key = $2 LIMIT 1`,
        [input.propertyId, `${input.idempotencyKey}:0`],
      );
      if (prior[0]) {
        const o = await q<{ invoice_no: string | null; total_amount: string | number; net_amount: string | number;
          sc_amount: string | number; gst_amount: string | number; table_label: string | null; channel: string }>(
          `SELECT invoice_no, total_amount, net_amount, sc_amount, gst_amount, table_label, channel
           FROM v2.pos_orders WHERE id = $1::uuid AND property_id = $2::uuid`,
          [prior[0].order_id, input.propertyId],
        );
        const r = o[0];
        return {
          checkId: prior[0].order_id,
          invNo: r?.invoice_no ?? null,
          dueNu: n(r?.total_amount),
          netNu: n(r?.net_amount),
          scNu: n(r?.sc_amount),
          gstNu: n(r?.gst_amount),
          changeNu: 0,
          shopName: await shopNameFor(q, input.propertyId),
          tableName: r?.table_label ?? "",
          channel: asChannel(r?.channel ?? "dine-in"),
          legs: [],
          lines: [],
          folioId: null,
          sold: [],
          replay: true,
        };
      }

      const order = await lockCheck(q, input.propertyId, input.checkId);
      const lines = await linesOf(q, input.propertyId, input.checkId);
      if (lines.some((l) => l.line_status === "pending")) {
        throw new HospError("Approve or reject QR orders before Pay", "PENDING");
      }
      const billable = lines.filter((l) => l.line_status === "approved");
      if (billable.length === 0) throw new HospError("No dishes to settle", "EMPTY");
      const totals = hospCheckTotals(lines.map(lineMath));
      const resolved = resolveHospTender({
        totalBtn: totals.total,
        mop: input.mop,
        cashGivenBtn: input.cashGivenNu ?? null,
        journal: input.journal ?? null,
        splits: input.splits,
      });
      if (!resolved.ok) throw new HospError(resolved.error, "TENDER");
      await drainSoldStockTx(q, {
        propertyId: input.propertyId,
        orderId: order.id,
        lines: billable
          .filter((l) => l.menu_item_id && n(l.qty) > 0)
          .map((l) => ({ lineId: l.id, menuItemId: l.menu_item_id!, qty: n(l.qty) })),
        staffId: staffUuid(ctx),
        allowOversold,
      });
      const legs: HospTenderLeg[] = resolved.legs.map((l) =>
        l.tender === "city_ledger" ? { ...l, externalRef: input.partyName!.trim() } : l,
      );

      let folioId: string | null = null;
      let folioLineId: string | null = null;
      if (input.mop === "room") {
        const bookingId = input.bookingId ?? order.booking_id;
        if (!bookingId) throw new HospError("Pick the in-house room for room charge", "ROOM");
        const folio = store.folios.find(
          (f) =>
            f.propertyId === input.propertyId &&
            f.bookingId === bookingId &&
            f.payerType === "guest",
        );
        if (!folio || folio.status !== "open") {
          throw new HospError("Guest folio not open for that room", "FOLIO");
        }
        const financeFn = commandHandlers.get("finance.postCharge");
        if (!financeFn) throw new HospError("finance.postCharge unavailable", "INTERNAL");
        const charged = await financeFn(
          {
            propertyId: input.propertyId,
            folioId: folio.id,
            description: `F&B ${order.table_label ?? "Counter"} · #${order.id.slice(0, 8)}`,
            netAmount: totals.net,
            kind: "fb",
            stream: "personal",
            idempotencyKey: input.idempotencyKey,
          },
          ctx,
        );
        if (!charged.ok) throw new HospError(charged.error, charged.code ?? "FOLIO");
        folioId = folio.id;
        const cd = charged.data as { id?: string };
        folioLineId = cd.id && UUID_RE.test(cd.id) ? cd.id : null;
        await q(
          `UPDATE v2.pos_orders SET booking_id = $3::uuid WHERE id = $1::uuid AND property_id = $2::uuid`,
          [order.id, input.propertyId, bookingId],
        );
      }

      let invNo: string | null = null;
      if (hospTenderIssuesInvoice(legs)) {
        const year = new Date().getUTCFullYear();
        const seq = await q<{ last_value: string | number }>(
          `INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
           VALUES ($1::uuid, 'POS', $2, 1)
           ON CONFLICT (property_id, kind, year) DO UPDATE
             SET last_value = v2.property_sequences.last_value + 1
           RETURNING last_value`,
          [input.propertyId, year],
        );
        invNo = `INV-POS-${year}-${String(n(seq[0]?.last_value) || 1).padStart(4, "0")}`;
      }

      const prop = store.ensureDemoProperty(input.propertyId);
      const staff = staffUuid(ctx);
      await q(
        `UPDATE v2.pos_orders
         SET status = 'settled', invoice_no = $3, net_amount = $4, sc_amount = $5, gst_amount = $6,
             total_amount = $7, settled_by_staff_id = $8::uuid, settled_at = now(),
             business_date = coalesce(business_date, $9::date), version = version + 1, updated_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [order.id, input.propertyId, invNo, totals.net, totals.sc, totals.bst, totals.total, staff, prop.currentBusinessDate],
      );
      for (const [i, leg] of legs.entries()) {
        await q(
          `INSERT INTO v2.pos_payments
             (property_id, order_id, tender, amount, cash_given, change_given, external_ref,
              folio_id, folio_line_id, idempotency_key, created_by_staff_id)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid, $9::uuid, $10, $11::uuid)`,
          [
            input.propertyId,
            order.id,
            leg.tender,
            leg.amount,
            leg.cashGiven,
            legs.length === 1 ? resolved.changeBtn : 0,
            leg.externalRef,
            leg.tender === "room_charge" ? folioId : null,
            leg.tender === "room_charge" ? folioLineId : null,
            `${input.idempotencyKey}:${i}`,
            staff,
          ],
        );
      }
      if (order.table_id) {
        await q(
          `UPDATE v2.dining_tables
           SET status = 'free', bill_requested_at = NULL, service_call_kind = NULL, service_call_at = NULL,
               updated_at = now()
           WHERE id = $1::uuid AND property_id = $2::uuid`,
          [order.table_id, input.propertyId],
        );
      }

      const soldMap = new Map<string, number>();
      for (const l of billable) {
        if (!l.menu_item_id) continue;
        soldMap.set(l.menu_item_id, (soldMap.get(l.menu_item_id) ?? 0) + n(l.qty));
      }
      return {
        checkId: order.id,
        invNo,
        dueNu: totals.total,
        netNu: totals.net,
        scNu: totals.sc,
        gstNu: totals.bst,
        changeNu: resolved.changeBtn,
        shopName: await shopNameFor(q, input.propertyId),
        tableName: order.table_label ?? "Counter",
        channel: asChannel(order.channel),
        legs: legs.map((l) => ({ tender: l.tender, amount: l.amount })),
        lines: billable.map((l) => ({ name: l.item_name, qty: n(l.qty), priceNu: n(l.net_unit) })),
        folioId,
        sold: [...soldMap.entries()].map(([menuItemId, qty]) => ({ menuItemId, qty })),
        replay: false,
      };
    });

    if (!out.replay) {
      ctx.emit({
        type: "pos.settled",
        aggregateType: "pos_order",
        aggregateId: out.checkId,
        payload: { tender: input.mop, invNo: out.invNo, total: out.dueNu, legs: out.legs },
      });
      ctx.emit({
        type: "pos.items_sold",
        aggregateType: "pos_order",
        aggregateId: out.checkId,
        payload: { lines: out.sold },
      });
      ctx.audit({
        action: "hosp.tender",
        entityType: "pos_order",
        entityId: out.checkId,
        after: { invNo: out.invNo, total: out.dueNu, legs: out.legs },
      });
    }
    return { ok: true, data: out };
  } catch (e) {
    return failure(e, "Settle");
  }
});

// ─── Guest QR (public, token is the capability) ────────────────────────────

/** Guest QR may only order items explicitly marked sell_online in v2.menu_items. */
export async function guestOrderableIds(propertyId: string): Promise<Set<string>> {
  const rows = await queryParams<{ id: string }>(
    `SELECT id::text FROM v2.menu_items
     WHERE property_id = $1::uuid AND coalesce(active, true) AND sell_online`,
    [propertyId],
  );
  return new Set(rows.map((r) => r.id));
}

async function tableByToken(token: string): Promise<{ id: string; propertyId: string; label: string } | null> {
  const t = token.trim();
  if (t.length < 8 || t.length > 64) return null;
  const rows = await queryParams<{ id: string; property_id: string; label: string }>(
    `SELECT id::text, property_id::text, label FROM v2.dining_tables
     WHERE qr_token = $1 AND coalesce(active, true) LIMIT 1`,
    [t],
  );
  const r = rows[0];
  return r ? { id: r.id, propertyId: r.property_id, label: r.label } : null;
}

/** Guest QR order lands on the same durable check, auto-approved and fired to KOT/BOT. */
export async function hospGuestOrder(input: {
  token: string;
  lines: Array<{ menuItemId: string; qty: number; note?: string }>;
  guestPhone?: string;
  idempotencyKey: string;
}): Promise<CommandResult<{ checkId: string; tableLabel: string; slips: HospSlip[] }>> {
  const gate = dbGate();
  if (gate) return gate;
  try {
    const table = await tableByToken(input.token);
    if (!table) return { ok: false, error: "Invalid or expired table QR", code: "QR" };
    if (input.lines.length === 0) return { ok: false, error: "Basket is empty", code: "EMPTY" };
    await ensureMenu(table.propertyId);
    const orderable = await guestOrderableIds(table.propertyId);
    const blocked = input.lines.find((l) => !orderable.has(l.menuItemId));
    if (blocked) {
      return { ok: false, error: "That dish is not on the guest menu", code: "NOT_GUEST_ORDERABLE" };
    }
    const menus = input.lines.map((l) => ({
      line: l,
      menu: priceableMenu(table.propertyId, l.menuItemId),
    }));
    const out = await withSqlTransaction(async (q) => {
      const checkId = await openCheckTx(q, {
        propertyId: table.propertyId,
        tableId: table.id,
        channel: "dine-in",
        covers: 1,
        bookingId: null,
        idempotencyKey: `${input.idempotencyKey}:open`,
        staffId: null,
      });
      await lockCheck(q, table.propertyId, checkId);
      for (const [i, m] of menus.entries()) {
        await insertLineTx(q, {
          propertyId: table.propertyId,
          checkId,
          menu: m.menu,
          qty: m.line.qty,
          note: (m.line.note ?? "").trim().slice(0, 200),
          lineStatus: "approved",
          source: "qr",
          guestPhone: input.guestPhone?.trim().slice(0, 40) || null,
          idempotencyKey: `${input.idempotencyKey}:${i}`,
        });
      }
      await touchCheck(q, table.propertyId, checkId);
      const fired = await fireTx(q, table.propertyId, checkId);
      return { checkId, slips: fired.slips };
    });
    return { ok: true, data: { checkId: out.checkId, tableLabel: table.label, slips: out.slips } };
  } catch (e) {
    return failure(e, "Guest order");
  }
}

export async function hospGuestServiceCall(
  token: string,
  kind: "waiter" | "water" | "bill",
): Promise<CommandResult<{ kind: string }>> {
  const gate = dbGate();
  if (gate) return gate;
  try {
    const table = await tableByToken(token);
    if (!table) return { ok: false, error: "Invalid or expired table QR", code: "QR" };
    if (kind === "bill") {
      await queryParams(
        `UPDATE v2.dining_tables SET bill_requested_at = now() WHERE id = $1::uuid AND property_id = $2::uuid`,
        [table.id, table.propertyId],
      );
    } else {
      await queryParams(
        `UPDATE v2.dining_tables SET service_call_kind = $3, service_call_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [table.id, table.propertyId, kind],
      );
    }
    return { ok: true, data: { kind } };
  } catch (e) {
    return failure(e, "Service call");
  }
}
import {
  assertCashTender,
  assertNoClientPrice,
  permission,
  posCheckTotalFromNet,
  resolveServerLineNet,
  settleFiscalForTender,
  type PosTenderKind,
} from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
} from "../platform/command.js";
import { store, type PosOrderRow } from "../platform/memory-store.js";
import { getDb, queryParams, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { quoteLineNet } from "./wave-c.js";
import { hydratePosMenuFromPublicDb } from "../platform/pos-menu-hydrate.js";
import { verifyManagerPinForProperty } from "./auth-pin.js";
import { commandHandlers, registerCommand } from "./registry.js";
import { drainSoldStockTx, StockShortError } from "./wave-pos-ops.js";

/** Catalog GET hydrates memory; commands must too or live menu UUIDs 404 as seed-only. */
async function ensureMenuReady(
  propertyId: string,
  menuItemId?: string,
): Promise<void> {
  store.ensurePosCatalog(propertyId);
  await hydratePosMenuFromPublicDb(propertyId);
  if (!menuItemId) return;
  const hit = store.menuItems.find(
    (m) => m.id === menuItemId && m.propertyId === propertyId && m.active,
  );
  if (!hit) {
    await hydratePosMenuFromPublicDb(propertyId, { force: true });
  }
}

const tenderSchema = z.enum([
  "cash",
  "card",
  "rma_qr",
  "city_ledger",
  "room_charge",
  "agent",
]);

registerCommand("pos.openShift", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      outletId: z.string().uuid(),
      openingFloatBtn: z.number().nonnegative(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  store.ensurePosCatalog(input.propertyId);
  const open = store.posShifts.find(
    (s) =>
      s.propertyId === input.propertyId &&
      s.outletId === input.outletId &&
      s.status === "open",
  );
  if (open) {
    return { ok: false, error: "Shift already open for outlet", code: "SHIFT_OPEN" };
  }
  const shift = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    outletId: input.outletId,
    status: "open" as const,
    openedAt: new Date().toISOString(),
    closedAt: null,
    openingFloatBtn: input.openingFloatBtn,
    closingFloatBtn: null,
  };
  store.posShifts.push(shift);
  ctx.audit({
    action: "pos.openShift",
    entityType: "pos_shift",
    entityId: shift.id,
    after: shift,
  });
  return { ok: true, data: shift };
});

registerCommand("pos.closeShift", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      shiftId: z.string().uuid(),
      closingFloatBtn: z.number().nonnegative(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const shift = store.posShifts.find(
    (s) => s.id === input.shiftId && s.propertyId === input.propertyId,
  );
  if (!shift || shift.status !== "open") {
    return { ok: false, error: "Open shift not found", code: "SHIFT" };
  }
  const unsettled = store.posOrders.filter(
    (o) =>
      o.propertyId === input.propertyId &&
      o.outletId === shift.outletId &&
      (o.status === "open" || o.status === "fired" || o.status === "billed"),
  );
  if (unsettled.length > 0) {
    return {
      ok: false,
      error: `${unsettled.length} unsettled POS bill(s) — settle before close`,
      code: "UNSETTLED",
    };
  }
  shift.status = "closed";
  shift.closedAt = new Date().toISOString();
  shift.closingFloatBtn = input.closingFloatBtn;
  ctx.audit({
    action: "pos.closeShift",
    entityType: "pos_shift",
    entityId: shift.id,
    after: shift,
  });
  return { ok: true, data: shift };
});

registerCommand("pos.openOrder", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      outletId: z.string().uuid().optional(),
      tableLabel: z.string().min(1).max(32),
      coverCount: z.number().int().positive().default(2),
      bookingId: z.string().uuid().nullable().optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const { outletId: defaultOutlet } = store.ensurePosCatalog(input.propertyId);
  const order = {
    id: crypto.randomUUID(),
    propertyId: input.propertyId,
    outletId: input.outletId ?? defaultOutlet,
    tableLabel: input.tableLabel,
    coverCount: input.coverCount,
    status: "open" as const,
    bookingId: input.bookingId ?? null,
    lines: [],
    tender: null,
    invNo: null,
    folioPosted: false,
    net: 0,
    total: 0,
    createdAt: new Date().toISOString(),
  };
  store.posOrders.push(order);
  return { ok: true, data: order };
});

registerCommand("pos.addItem", async (raw, ctx) => {
  const priceGate = assertNoClientPrice(raw);
  if (!priceGate.ok) return priceGate;

  const input = z
    .object({
      propertyId: z.string().uuid(),
      orderId: z.string().uuid(),
      menuItemId: z.string().uuid(),
      qty: z.number().int().positive(),
      note: z.string().max(200).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  await ensureMenuReady(input.propertyId, input.menuItemId);
  const order = store.posOrders.find(
    (o) => o.id === input.orderId && o.propertyId === input.propertyId,
  );
  if (!order || order.status === "settled" || order.status === "void") {
    return { ok: false, error: "Order not open", code: "ORDER" };
  }
  const menu = store.menuItems.find(
    (m) =>
      m.id === input.menuItemId &&
      m.propertyId === input.propertyId &&
      m.active,
  );
  if (!menu) return { ok: false, error: "Menu item not found", code: "MENU" };
  if (menu.eightySixed) {
    return { ok: false, error: "Item is 86'd", code: "EIGHTY_SIX" };
  }
  const priced = resolveServerLineNet({
    menuNetPrice: menu.netPrice,
    qty: input.qty,
  });
  if (!priced.ok) return { ok: false, error: priced.error, code: "POS_PRICE" };

  const line = {
    id: crypto.randomUUID(),
    menuItemId: menu.id,
    name: menu.name,
    station: menu.station,
    qty: input.qty,
    netUnit: menu.netPrice,
    note: input.note,
    voided: false,
  };
  order.lines.push(line);
  order.net = order.lines
    .filter((l) => !l.voided)
    .reduce((s, l) => s + l.netUnit * l.qty, 0);
  order.total = posCheckTotalFromNet(order.net).total;

  return {
    ok: true,
    data: {
      orderId: order.id,
      line,
      priceSource: "server_menu" as const,
      persisted: "memory" as const,
    },
  };
});

registerCommand("pos.fire", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      orderId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const order = store.posOrders.find(
    (o) => o.id === input.orderId && o.propertyId === input.propertyId,
  );
  if (!order) return { ok: false, error: "Order not found", code: "ORDER" };
  const live = order.lines.filter((l) => !l.voided && !l.kotFired);
  if (live.length === 0) {
    return { ok: false, error: "No new unsent lines to fire", code: "EMPTY" };
  }

  const byStation = new Map<string, typeof live>();
  for (const line of live) {
    const list = byStation.get(line.station) ?? [];
    list.push(line);
    byStation.set(line.station, list);
  }

  const kotIds: string[] = [];
  const db = getDb();
  for (const [station, lines] of byStation) {
    const id = crypto.randomUUID();
    const ticketNo = store.nextKotNo(input.propertyId);
    kotIds.push(id);
    store.kotTickets.push({
      id,
      propertyId: input.propertyId,
      orderId: order.id,
      ticketNo,
      station,
      status: "preparing",
      tableLabel: order.tableLabel,
      createdAt: Date.now(),
      lines: lines.map((l) => ({
        menuItemId: l.menuItemId,
        name: l.name,
        qty: l.qty,
        note: l.note,
      })),
    });
    for (const l of lines) {
      l.kotFired = true;
    }
    if (db) {
      void queryParams(
        `INSERT INTO v2.pos_orders (id, property_id, status, booking_id, table_label, covers, net_amount, total_amount)
         VALUES ($1::uuid, $2::uuid, 'fired', $3::uuid, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET status = 'fired', net_amount = EXCLUDED.net_amount, total_amount = EXCLUDED.total_amount`,
        [order.id, input.propertyId, order.bookingId ?? null, order.tableLabel, order.coverCount, order.net, order.total],
      )
        .then(() =>
          queryParams(
            `INSERT INTO v2.kot_tickets (id, property_id, order_id, kot_no, station, table_label, status)
             VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, 'preparing')
             ON CONFLICT (id) DO NOTHING`,
            [id, input.propertyId, order.id, ticketNo, station, order.tableLabel],
          ),
        )
        .catch(() => {
          /* 0024_pos_stock_print_jobs.sql not yet applied — RAM state remains active */
        });
    }
  }
  order.status = "fired";
  ctx.emit({
    type: "pos.fired",
    aggregateType: "pos_order",
    aggregateId: order.id,
    payload: { kotIds },
  });
  return { ok: true, data: { orderId: order.id, status: "fired", kotIds } };
});

registerCommand("pos.voidLine", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      orderId: z.string().uuid(),
      lineId: z.string().uuid(),
      managerPin: z.string().min(4).max(8),
      reason: z.string().min(2).max(200),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const pin = await verifyManagerPinForProperty(input.propertyId, input.managerPin);
  if (!pin.ok) return { ok: false, error: pin.error, code: "PIN" };

  const order = store.posOrders.find(
    (o) => o.id === input.orderId && o.propertyId === input.propertyId,
  );
  if (!order || order.status === "settled") {
    return { ok: false, error: "Order not voidable", code: "ORDER" };
  }
  const line = order.lines.find((l) => l.id === input.lineId);
  if (!line || line.voided) {
    return { ok: false, error: "Line not found", code: "LINE" };
  }
  line.voided = true;
  order.net = order.lines
    .filter((l) => !l.voided)
    .reduce((s, l) => s + l.netUnit * l.qty, 0);
  order.total = posCheckTotalFromNet(order.net).total;
  ctx.emit({
    type: "pos.void",
    aggregateType: "pos_order",
    aggregateId: order.id,
    payload: { lineId: line.id, reason: input.reason },
  });
  ctx.audit({
    action: "pos.voidLine",
    entityType: "pos_order_line",
    entityId: line.id,
    reason: input.reason,
  });
  return { ok: true, data: { orderId: order.id, lineId: line.id } };
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Settled order header + item lines. Refuses to touch an order id that belongs to another property. */
async function persistSettledOrderTx(
  tx: TxQueryFn,
  p: {
    order: PosOrderRow;
    propertyId: string;
    bookingId: string | null;
    businessDate: string;
    invNo: string | null;
    staffUuid: string | null;
    idempotencyKey: string;
  },
): Promise<void> {
  const { order } = p;
  const taxBreakdown = posCheckTotalFromNet(order.net);
  const saved = await tx<{ id: string }>(
    `INSERT INTO v2.pos_orders
       (id, property_id, status, booking_id, business_date, sale_path, table_label, covers,
        invoice_no, net_amount, sc_amount, gst_amount, total_amount, settled_by_staff_id, settled_at, idempotency_key)
     VALUES ($1::uuid, $2::uuid, 'settled', $3::uuid, $4::date, $5, $6, $7,
             $8, $9, $10, $11, $12, $13::uuid, now(), $14)
     ON CONFLICT (id) DO UPDATE SET
       status = 'settled',
       booking_id = COALESCE(EXCLUDED.booking_id, v2.pos_orders.booking_id),
       invoice_no = COALESCE(v2.pos_orders.invoice_no, EXCLUDED.invoice_no),
       net_amount = EXCLUDED.net_amount,
       sc_amount = EXCLUDED.sc_amount,
       gst_amount = EXCLUDED.gst_amount,
       total_amount = EXCLUDED.total_amount,
       settled_by_staff_id = EXCLUDED.settled_by_staff_id,
       settled_at = now()
     WHERE v2.pos_orders.property_id = EXCLUDED.property_id
     RETURNING id::text`,
    [
      order.id,
      p.propertyId,
      p.bookingId,
      p.businessDate,
      order.tableLabel === "Counter" ? "counter" : "table",
      order.tableLabel,
      order.coverCount,
      p.invNo,
      order.net,
      taxBreakdown.sc,
      taxBreakdown.bst,
      order.total,
      p.staffUuid,
      p.idempotencyKey,
    ],
  );
  if (saved.length === 0) throw new Error("POS order id belongs to another property");
  for (const l of order.lines) {
    await tx(
      `INSERT INTO v2.pos_order_lines
         (id, property_id, order_id, menu_item_id, item_name, station, qty, net_unit, line_net, note, voided)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO NOTHING`,
      [
        l.id,
        p.propertyId,
        order.id,
        UUID_RE.test(l.menuItemId) ? l.menuItemId : null,
        l.name,
        l.station,
        l.qty,
        l.netUnit,
        l.netUnit * l.qty,
        l.note ?? null,
        l.voided,
      ],
    );
  }
}

/**
 * Room charge: folio line + settled order + item lines + room_charge payment commit together,
 * under a folio row lock. A retry with the same idempotency key returns the original folio line.
 */
async function settleRoomChargeAtomic(p: {
  order: PosOrderRow;
  folio: (typeof store.folios)[number];
  bookingId: string;
  description: string;
  propertyId: string;
  businessDate: string;
  staffId: string;
  idempotencyKey: string;
  allowOversold: boolean;
}): Promise<
  | { ok: true; lineId: string; totalAmount: number; replay: boolean }
  | { ok: false; error: string; code: string }
> {
  const tax = quoteLineNet(p.propertyId, Math.abs(p.order.net));
  const sign = p.order.net < 0 ? -1 : 1;
  const leg = {
    net: sign * tax.amountBtn,
    sc: sign * tax.serviceChargeBtn,
    gst: sign * tax.gstBtn,
    total: sign * tax.totalBtn,
  };
  const staffUuid = UUID_RE.test(p.staffId) ? p.staffId : null;
  const newLineId = crypto.randomUUID();
  type TxOutcome =
    | { ok: true; lineId: string; totalAmount: number; replay: boolean }
    | { ok: false; error: string; code: string };
  let outcome: TxOutcome;
  try {
    outcome = await withSqlTransaction<TxOutcome>(async (tx) => {
      const folioRow = await tx<{ status: string; booking_id: string | null }>(
        `SELECT status, booking_id::text FROM v2.folios
         WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
        [p.folio.id, p.propertyId],
      );
      if (!folioRow[0]) return { ok: false, error: "Guest folio not found", code: "FOLIO" };
      if (folioRow[0].status !== "open") {
        return { ok: false, error: `Folio is ${folioRow[0].status}`, code: "STATE" };
      }
      if (folioRow[0].booking_id && folioRow[0].booking_id !== p.bookingId) {
        return { ok: false, error: "Folio belongs to another booking", code: "FOLIO" };
      }
      const prior = await tx<{ id: string; total_amount: string }>(
        `SELECT id::text, total_amount::text FROM v2.folio_lines
         WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [p.propertyId, p.idempotencyKey],
      );
      if (prior[0]) {
        return { ok: true, lineId: prior[0].id, totalAmount: Number(prior[0].total_amount), replay: true };
      }
      await drainSoldStockTx(tx, {
        propertyId: p.propertyId,
        orderId: p.order.id,
        lines: p.order.lines
          .filter((l) => !l.voided)
          .map((l) => ({ lineId: l.id, menuItemId: l.menuItemId, qty: l.qty })),
        staffId: staffUuid,
        allowOversold: p.allowOversold,
      });
      await tx(
        `INSERT INTO v2.folio_lines
           (id, property_id, folio_id, kind, description, net_amount, sc_amount, gst_amount, total_amount, idempotency_key)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'fb', $4, $5, $6, $7, $8, $9::uuid)`,
        [newLineId, p.propertyId, p.folio.id, p.description, leg.net, leg.sc, leg.gst, leg.total, p.idempotencyKey],
      );
      await persistSettledOrderTx(tx, {
        order: p.order,
        propertyId: p.propertyId,
        bookingId: p.bookingId,
        businessDate: p.businessDate,
        invNo: null,
        staffUuid,
        idempotencyKey: p.idempotencyKey,
      });
      await tx(
        `INSERT INTO v2.pos_payments
           (property_id, order_id, tender, amount, folio_id, folio_line_id, idempotency_key, created_by_staff_id)
         VALUES ($1::uuid, $2::uuid, 'room_charge', $3, $4::uuid, $5::uuid, $6, $7::uuid)`,
        [p.propertyId, p.order.id, leg.total, p.folio.id, newLineId, p.idempotencyKey, staffUuid],
      );
      return { ok: true, lineId: newLineId, totalAmount: leg.total, replay: false };
    });
  } catch (err) {
    if (err instanceof StockShortError) return { ok: false, error: err.message, code: err.code };
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[pos.settle] room charge persist failed", { orderId: p.order.id, err: msg });
    return { ok: false, error: `POS_ROOM_CHARGE_FAILED: ${msg}`, code: "PERSIST" };
  }
  if (!outcome.ok) return outcome;
  if (!outcome.replay) {
    store.folioLines.push({
      id: outcome.lineId,
      folioId: p.folio.id,
      propertyId: p.propertyId,
      description: p.description,
      net: leg.net,
      scAmount: leg.sc,
      gstAmount: leg.gst,
      totalAmount: leg.total,
      sourceType: "fb",
      sourceId: outcome.lineId,
      stream: "personal",
    });
    p.folio.balance = Math.round((p.folio.balance + leg.total) * 100) / 100;
  }
  return outcome;
}

registerCommand("pos.settle", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      orderId: z.string().uuid(),
      tender: tenderSchema,
      cashGivenBtn: z.number().nonnegative().optional(),
      bookingId: z.string().uuid().nullable().optional(),
      folioId: z.string().uuid().nullable().optional(),
      managerPin: z.string().optional(),
      stockOverridePin: z.string().max(8).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("pos", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  let allowOversold = false;
  if (input.stockOverridePin) {
    const pin = await verifyManagerPinForProperty(input.propertyId, input.stockOverridePin);
    if (!pin.ok) return { ok: false, error: "Manager PIN not accepted for stock override", code: "PIN" };
    allowOversold = true;
  }

  const order = store.posOrders.find(
    (o) => o.id === input.orderId && o.propertyId === input.propertyId,
  );
  if (!order || order.status === "settled" || order.status === "void") {
    return { ok: false, error: "Order not settleable", code: "ORDER" };
  }
  const live = order.lines.filter((l) => !l.voided);
  if (live.length === 0) {
    return { ok: false, error: "No lines to settle", code: "EMPTY" };
  }

  const tender = input.tender as PosTenderKind;
  if (tender === "city_ledger" || tender === "agent") {
    const pin = await verifyManagerPinForProperty(input.propertyId, input.managerPin);
    if (!pin.ok) {
      return {
        ok: false,
        error: "Manager PIN required for agent / city ledger",
        code: "PIN",
      };
    }
  }

  order.net = live.reduce((s, l) => s + l.netUnit * l.qty, 0);
  order.total = posCheckTotalFromNet(order.net).total;

  if (tender === "cash") {
    const cash = assertCashTender({
      totalBtn: order.total,
      cashGivenBtn: input.cashGivenBtn ?? 0,
    });
    if (!cash.ok) return { ok: false, error: cash.error, code: "CASH" };
  }

  if (tender === "room_charge") {
    const bookingId = input.bookingId ?? order.bookingId;
    if (!bookingId) {
      return { ok: false, error: "bookingId required for room charge", code: "ROOM" };
    }
    const folio =
      (input.folioId
        ? store.folios.find(
            (f) => f.id === input.folioId && f.propertyId === input.propertyId,
          )
        : null) ??
      store.folios.find(
        (f) =>
          f.propertyId === input.propertyId &&
          f.bookingId === bookingId &&
          f.payerType === "guest",
      );
    if (!folio || folio.status !== "open") {
      return {
        ok: false,
        error: "Guest folio not found for booking — create reservation first",
        code: "FOLIO",
      };
    }
    const description = `POS ${order.tableLabel} · #${order.id.slice(0, 8)}`;
    let chargeData: { totalAmount?: number; id?: string };
    const roomDb = getDb();
    if (roomDb) {
      const posted = await settleRoomChargeAtomic({
        order,
        folio,
        bookingId,
        description,
        propertyId: input.propertyId,
        businessDate: store.ensureDemoProperty(input.propertyId).currentBusinessDate,
        staffId: ctx.actor.staffId,
        idempotencyKey: input.idempotencyKey,
        allowOversold,
      });
      if (!posted.ok) return posted;
      chargeData = { id: posted.lineId, totalAmount: posted.totalAmount };
      ctx.audit({
        action: "finance.postCharge",
        entityType: "folio",
        entityId: folio.id,
        after: { lineId: posted.lineId, description, total: posted.totalAmount, posOrderId: order.id },
      });
      ctx.emit({
        type: "folio.balance_changed",
        aggregateType: "folio",
        aggregateId: folio.id,
        payload: { delta: posted.replay ? 0 : posted.totalAmount, balance: folio.balance },
      });
    } else {
      const financeFn = commandHandlers.get("finance.postCharge");
      if (!financeFn) {
        return { ok: false, error: "finance.postCharge unavailable", code: "INTERNAL" };
      }
      const charged = await financeFn(
        {
          propertyId: input.propertyId,
          folioId: folio.id,
          description,
          netAmount: order.net,
          kind: "fb",
          stream: "personal",
          idempotencyKey: input.idempotencyKey,
        },
        ctx,
      );
      if (!charged.ok) return charged;
      chargeData = charged.data as { totalAmount?: number; id?: string };
    }
    order.folioPosted = true;
    order.folioLineId = chargeData.id ?? null;
    order.bookingId = bookingId;
    order.tender = tender;
    order.status = "settled";
    order.invNo = null;
    ctx.emit({
      type: "pos.room_charged",
      aggregateType: "pos_order",
      aggregateId: order.id,
      payload: {
        folioId: folio.id,
        bookingId,
        total: chargeData.totalAmount ?? order.total,
        lineId: chargeData.id,
        issueInv: false,
      },
    });
    ctx.emit({
      type: "pos.items_sold",
      aggregateType: "pos_order",
      aggregateId: order.id,
      payload: {
        lines: live.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty })),
      },
    });
    return {
      ok: true,
      data: {
        orderId: order.id,
        tender,
        issueInv: false,
        invNo: null,
        folioId: folio.id,
        total: chargeData.totalAmount ?? order.total,
      },
    };
  }

  const fiscal = settleFiscalForTender(tender);
  let invNo: string | null = null;
  const db = getDb();
  const prop = store.ensureDemoProperty(input.propertyId);
  const year = new Date().getUTCFullYear();
  const staffUuid = /^[0-9a-f-]{36}$/i.test(ctx.actor.staffId) ? ctx.actor.staffId : null;

  if (db) {
    try {
      await withSqlTransaction(async (tx) => {
        if (fiscal.issueInv) {
          const seq = await tx<{ last_value: string | number }>(
            `INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
             VALUES ($1::uuid, 'POS', $2, 1)
             ON CONFLICT (property_id, kind, year) DO UPDATE
               SET last_value = v2.property_sequences.last_value + 1
             RETURNING last_value`,
            [input.propertyId, year],
          );
          invNo = `INV-POS-${year}-${String(Number(seq[0]?.last_value ?? 1)).padStart(4, "0")}`;
        }
        await persistSettledOrderTx(tx, {
          order,
          propertyId: input.propertyId,
          bookingId: order.bookingId ?? null,
          businessDate: prop.currentBusinessDate,
          invNo,
          staffUuid,
          idempotencyKey: input.idempotencyKey,
        });
        await drainSoldStockTx(tx, {
          propertyId: input.propertyId,
          orderId: order.id,
          lines: live.map((l) => ({ lineId: l.id, menuItemId: l.menuItemId, qty: l.qty })),
          staffId: staffUuid,
          allowOversold,
        });
        await tx(
          `INSERT INTO v2.pos_payments
             (property_id, order_id, tender, amount, cash_given, change_given, idempotency_key, created_by_staff_id)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid)
           ON CONFLICT (property_id, idempotency_key) DO NOTHING`,
          [
            input.propertyId,
            order.id,
            tender,
            order.total,
            input.cashGivenBtn ?? null,
            input.cashGivenBtn != null ? Math.max(0, input.cashGivenBtn - order.total) : null,
            input.idempotencyKey,
            staffUuid,
          ],
        );
      });
    } catch (err) {
      if (err instanceof StockShortError) return { ok: false, error: err.message, code: err.code };
      const msg = err instanceof Error ? err.message : String(err);
      if (process.env.NODE_ENV === "production") {
        return { ok: false, error: `POS_SETTLE_PERSIST_FAILED: ${msg}`, code: "PERSIST" };
      }
      if (fiscal.issueInv && !invNo) {
        invNo = store.nextPosInv(input.propertyId);
      }
    }
  } else if (fiscal.issueInv) {
    invNo = store.nextPosInv(input.propertyId);
  }
  order.invNo = invNo;
  order.tender = tender;
  order.status = "settled";
  ctx.emit({
    type: "pos.settled",
    aggregateType: "pos_order",
    aggregateId: order.id,
    payload: { tender, invNo, total: order.total, issueInv: fiscal.issueInv },
  });
  ctx.emit({
    type: "pos.items_sold",
    aggregateType: "pos_order",
    aggregateId: order.id,
    payload: {
      lines: live.map((l) => ({ menuItemId: l.menuItemId, qty: l.qty })),
    },
  });
  return {
    ok: true,
    data: {
      orderId: order.id,
      tender,
      issueInv: fiscal.issueInv,
      invNo,
      total: order.total,
    },
  };
});

registerCommand("kds.bump", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      ticketId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("kds", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const ticket = store.kotTickets.find(
    (t) => t.id === input.ticketId && t.propertyId === input.propertyId,
  );
  if (!ticket) return { ok: false, error: "Ticket not found", code: "KOT" };
  if (ticket.status === "bumped") {
    return { ok: false, error: "Already bumped", code: "KOT" };
  }
  ticket.status = "bumped";
  if (getDb()) {
    void queryParams(
      `UPDATE v2.kot_tickets SET status = 'bumped' WHERE id = $1::uuid AND property_id = $2::uuid`,
      [ticket.id, input.propertyId],
    ).catch(() => {});
  }
  ctx.emit({
    type: "kot.ready",
    aggregateType: "kot_ticket",
    aggregateId: ticket.id,
    payload: { orderId: ticket.orderId },
  });
  return { ok: true, data: { ticketId: ticket.id, status: "ready" } };
});

registerCommand("kds.recall", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      ticketId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("kds", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const ticket = store.kotTickets.find(
    (t) => t.id === input.ticketId && t.propertyId === input.propertyId,
  );
  if (!ticket) return { ok: false, error: "Ticket not found", code: "KOT" };
  ticket.status = "preparing";
  ticket.createdAt = Date.now();
  return { ok: true, data: { ticketId: ticket.id, status: "preparing" } };
});

registerCommand("kds.mark86", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      menuItemId: z.string().uuid(),
      eightySixed: z.boolean(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("kds", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  await ensureMenuReady(input.propertyId, input.menuItemId);
  const menu = store.menuItems.find(
    (m) => m.id === input.menuItemId && m.propertyId === input.propertyId,
  );
  if (!menu) return { ok: false, error: "Menu item not found", code: "MENU" };
  menu.eightySixed = input.eightySixed;
  ctx.emit({
    type: "item.86",
    aggregateType: "menu_item",
    aggregateId: menu.id,
    payload: { eightySixed: input.eightySixed },
  });
  return { ok: true, data: { menuItemId: menu.id, eightySixed: menu.eightySixed } };
});

registerCommand("housekeeping.setStatus", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      roomId: z.string().uuid(),
      status: z.enum(["dirty", "cleaning", "clean", "inspected", "ooo", "oos"]),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("housekeeping", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const room = store.rooms.find(
    (r) => r.id === input.roomId && r.propertyId === input.propertyId,
  );
  const db = getDb();
  if (db) {
    await queryParams(
      `UPDATE v2.rooms SET hk_status = $1 WHERE id = $2::uuid AND property_id = $3::uuid`,
      [input.status, input.roomId, input.propertyId],
    );
  }
  if (room) room.hkStatus = input.status;
  ctx.emit({
    type: "room.status_changed",
    aggregateType: "room",
    aggregateId: input.roomId,
    payload: { status: input.status },
  });
  return { ok: true, data: { roomId: input.roomId, status: input.status } };
});

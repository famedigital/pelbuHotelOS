/**
 * What a stay actually ate and drank (POS), separate from the meal plan.
 * StayHub "F&B consumed" reads this and expands each lump room-charge folio line into its items.
 *
 *   command pos.ordersForBooking   settled POS orders charged to / tagged with a booking
 */
import { getDb, queryParams } from "@hos-v2/db";
import { permission } from "@hos-v2/domain";
import { z } from "zod";
import { assertPermission, assertProperty } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

export type StayFnbItem = {
  name: string;
  qty: number;
  netUnit: number;
  lineNet: number;
  voided: boolean;
  station: string | null;
  category: string | null;
};

export type StayFnbOrder = {
  orderId: string;
  outletLabel: string;
  salePath: string | null;
  businessDate: string | null;
  settledAt: string | null;
  status: string;
  tender: string | null;
  folioLineId: string | null;
  net: number;
  total: number;
  items: StayFnbItem[];
};

type OrderRow = {
  id: string;
  table_label: string | null;
  sale_path: string | null;
  business_date: string | null;
  settled_at: string | null;
  status: string;
  net_amount: string | null;
  total_amount: string | null;
  tender: string | null;
  folio_line_id: string | null;
};

type LineRow = {
  order_id: string;
  item_name: string | null;
  qty: string;
  net_unit: string;
  line_net: string | null;
  voided: boolean;
  station: string | null;
  category: string | null;
};

const inputSchema = z
  .object({
    propertyId: z.string().uuid(),
    bookingId: z.string().uuid(),
  })
  .strict();

async function ordersFromDb(propertyId: string, bookingId: string, folioIds: string[]): Promise<StayFnbOrder[]> {
  const orders = await queryParams<OrderRow>(
    `SELECT o.id::text, o.table_label, o.sale_path, o.business_date::text, o.settled_at::text, o.status,
            o.net_amount::text, o.total_amount::text,
            pay.tender, pay.folio_line_id::text
     FROM v2.pos_orders o
     LEFT JOIN LATERAL (
       SELECT p.tender, p.folio_line_id
       FROM v2.pos_payments p
       WHERE p.order_id = o.id AND p.property_id = o.property_id
       ORDER BY (p.tender = 'room_charge') DESC, p.created_at
       LIMIT 1
     ) pay ON true
     WHERE o.property_id = $1::uuid
       AND o.status IN ('settled', 'billed', 'closed')
       AND (
         o.booking_id = $2::uuid
         OR EXISTS (
           SELECT 1 FROM v2.pos_payments p2
           WHERE p2.order_id = o.id AND p2.property_id = $1::uuid AND p2.folio_id = ANY($3::uuid[])
         )
       )
     ORDER BY COALESCE(o.settled_at, o.created_at)
     LIMIT 300`,
    [propertyId, bookingId, folioIds],
  );
  if (orders.length === 0) return [];
  const lines = await queryParams<LineRow>(
    `SELECT l.order_id::text, l.item_name, l.qty::text, l.net_unit::text, l.line_net::text, l.voided,
            l.station, m.category
     FROM v2.pos_order_lines l
     LEFT JOIN v2.menu_items m ON m.id = l.menu_item_id AND m.property_id = l.property_id
     WHERE l.property_id = $1::uuid AND l.order_id = ANY($2::uuid[])
     ORDER BY l.created_at`,
    [propertyId, orders.map((o) => o.id)],
  );
  const byOrder = new Map<string, StayFnbItem[]>();
  for (const l of lines) {
    const qty = Number(l.qty) || 0;
    const netUnit = Number(l.net_unit) || 0;
    const list = byOrder.get(l.order_id) ?? [];
    list.push({
      name: l.item_name?.trim() || "Item",
      qty,
      netUnit,
      lineNet: l.line_net != null ? Number(l.line_net) : qty * netUnit,
      voided: l.voided,
      station: l.station,
      category: l.category,
    });
    byOrder.set(l.order_id, list);
  }
  return orders.map((o) => ({
    orderId: o.id,
    outletLabel: o.table_label?.trim() || (o.sale_path === "counter" ? "Counter" : "Restaurant"),
    salePath: o.sale_path,
    businessDate: o.business_date,
    settledAt: o.settled_at,
    status: o.status,
    tender: o.tender,
    folioLineId: o.folio_line_id,
    net: Number(o.net_amount) || 0,
    total: Number(o.total_amount) || 0,
    items: byOrder.get(o.id) ?? [],
  }));
}

function ordersFromMemory(propertyId: string, bookingId: string): StayFnbOrder[] {
  return store.posOrders
    .filter((o) => o.propertyId === propertyId && o.bookingId === bookingId && o.status === "settled")
    .map((o) => ({
      orderId: o.id,
      outletLabel: o.tableLabel,
      salePath: o.tableLabel === "Counter" ? "counter" : "table",
      businessDate: o.createdAt.slice(0, 10),
      settledAt: null,
      status: o.status,
      tender: o.tender,
      folioLineId: o.folioLineId ?? null,
      net: o.net,
      total: o.total,
      items: o.lines.map((l) => ({
        name: l.name,
        qty: l.qty,
        netUnit: l.netUnit,
        lineNet: l.netUnit * l.qty,
        voided: l.voided,
        station: l.station ?? null,
        category: null,
      })),
    }));
}

registerCommand("pos.ordersForBooking", async (raw, ctx) => {
  const input = inputSchema.parse(raw);
  const noStayView = assertPermission(ctx.actor, permission("stayview", "view"));
  const denied =
    (noStayView ? assertPermission(ctx.actor, permission("finance", "view")) : null) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const booking = store.bookings.find((b) => b.id === input.bookingId && b.propertyId === input.propertyId);
  if (!booking) return { ok: false, error: "Booking not found", code: "NOT_FOUND" };
  const folioIds = store.folios
    .filter((f) => f.bookingId === booking.id && f.propertyId === input.propertyId)
    .map((f) => f.id);

  const orders = getDb()
    ? await ordersFromDb(input.propertyId, booking.id, folioIds)
    : ordersFromMemory(input.propertyId, booking.id);
  const live = orders.flatMap((o) => o.items.filter((i) => !i.voided));
  return {
    ok: true,
    data: {
      bookingId: booking.id,
      orders,
      totals: {
        orders: orders.length,
        items: live.reduce((s, i) => s + i.qty, 0),
        net: Math.round(orders.reduce((s, o) => s + o.net, 0) * 100) / 100,
        total: Math.round(orders.reduce((s, o) => s + o.total, 0) * 100) / 100,
      },
    },
  };
});

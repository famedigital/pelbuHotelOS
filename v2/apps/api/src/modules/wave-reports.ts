/**
 * Postgres-backed reports.run — POS, purchases, stock, GST, AP aging, voids.
 * Parameterized and scoped by property_id. Fail closed when DATABASE_URL is absent.
 */
import { queryParams, requireDb } from "@hos-v2/db";
import { permission } from "@hos-v2/domain";
import { z } from "zod";
import { assertPermission, assertProperty } from "../platform/command.js";
import { registerCommand } from "./registry.js";

const REPORT_IDS = [
  "pos_sales",
  "pos_velocity",
  "z_report",
  "purchase_register",
  "stock_valuation",
  "stock_movements",
  "food_cost",
  "void_discount",
  "ap_aging",
  "gst_sales",
  "gst_purchase",
  "trial_balance",
] as const;

type ReportRow = Record<string, unknown>;

function monthBounds(date: string): { from: string; to: string } {
  const ym = date.slice(0, 7);
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 2026, m ?? 1, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
}

registerCommand("reports.run", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      reportId: z.string().min(1),
      date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("reports", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) {
    return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  }

  const bounds = input.from && input.to ? { from: input.from, to: input.to } : monthBounds(input.date);
  const reportId = (REPORT_IDS as readonly string[]).includes(input.reportId)
    ? input.reportId
    : input.reportId;
  const propertyId = input.propertyId;
  let rows: ReportRow[] = [];

  if (reportId === "pos_sales" || reportId === "pos_velocity") {
    rows = await queryParams(
      `SELECT o.business_date::text AS business_date,
              o.invoice_no,
              o.status,
              o.sale_path,
              o.table_label,
              o.net_amount,
              o.sc_amount,
              o.gst_amount,
              o.discount_amount,
              o.total_amount,
              o.settled_at
       FROM v2.pos_orders o
       WHERE o.property_id = $1::uuid
         AND coalesce(o.business_date, (o.created_at AT TIME ZONE 'Asia/Thimphu')::date)
             BETWEEN $2::date AND $3::date
       ORDER BY o.created_at DESC
       LIMIT 2000`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "z_report") {
    rows = await queryParams(
      `SELECT p.tender,
              COUNT(*)::int AS tender_count,
              COALESCE(SUM(p.amount), 0) AS amount
       FROM v2.pos_payments p
       JOIN v2.pos_orders o ON o.id = p.order_id
       WHERE p.property_id = $1::uuid
         AND coalesce(o.business_date, (o.created_at AT TIME ZONE 'Asia/Thimphu')::date)
             BETWEEN $2::date AND $3::date
         AND o.status = 'settled'
       GROUP BY p.tender
       ORDER BY p.tender`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "purchase_register") {
    rows = await queryParams(
      `SELECT bill_no, bill_date::text AS bill_date, supplier_name, category,
              taxable_btn, gst_btn, non_taxable_btn, grand_total_btn, payment_mode, status
       FROM v2.procurement_bills
       WHERE property_id = $1::uuid
         AND bill_date BETWEEN $2::date AND $3::date
       ORDER BY bill_date DESC, bill_no
       LIMIT 2000`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "stock_valuation") {
    rows = await queryParams(
      `SELECT code, name, category, base_uom, on_hand_qty, cost_per_base,
              ROUND((on_hand_qty * cost_per_base)::numeric, 2) AS value_btn,
              reorder_level
       FROM v2.inventory_skus
       WHERE property_id = $1::uuid AND active = true
       ORDER BY name
       LIMIT 2000`,
      [propertyId],
    );
  } else if (reportId === "stock_movements") {
    rows = await queryParams(
      `SELECT m.created_at, s.code, s.name, m.kind, m.qty_delta, m.unit_cost, m.note, m.ref_type
       FROM v2.stock_movements m
       JOIN v2.inventory_skus s ON s.id = m.sku_id
       WHERE m.property_id = $1::uuid
         AND (m.created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date
       ORDER BY m.created_at DESC
       LIMIT 2000`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "food_cost") {
    rows = await queryParams(
      `SELECT l.item_name,
              SUM(l.qty) AS qty,
              SUM(l.line_net) AS sales_net,
              COALESCE(mi.cost_price, 0) AS unit_cost,
              ROUND((SUM(l.qty) * COALESCE(mi.cost_price, 0))::numeric, 2) AS food_cost
       FROM v2.pos_order_lines l
       JOIN v2.pos_orders o ON o.id = l.order_id
       LEFT JOIN v2.menu_items mi ON mi.id = l.menu_item_id
       WHERE l.property_id = $1::uuid
         AND l.voided = false
         AND o.status = 'settled'
         AND coalesce(o.business_date, (o.created_at AT TIME ZONE 'Asia/Thimphu')::date)
             BETWEEN $2::date AND $3::date
       GROUP BY l.item_name, mi.cost_price
       ORDER BY food_cost DESC
       LIMIT 2000`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "void_discount") {
    rows = await queryParams(
      `SELECT o.invoice_no, o.business_date::text AS business_date, o.status,
              o.discount_amount, o.void_reason, o.total_amount
       FROM v2.pos_orders o
       WHERE o.property_id = $1::uuid
         AND coalesce(o.business_date, (o.created_at AT TIME ZONE 'Asia/Thimphu')::date)
             BETWEEN $2::date AND $3::date
         AND (o.status = 'voided' OR coalesce(o.discount_amount, 0) > 0)
       ORDER BY o.created_at DESC
       LIMIT 2000`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "ap_aging") {
    rows = await queryParams(
      `SELECT supplier_name, bill_no, bill_date::text AS bill_date, grand_total_btn, payment_mode, status,
              (CURRENT_DATE - bill_date) AS age_days
       FROM v2.procurement_bills
       WHERE property_id = $1::uuid
         AND payment_mode IN ('credit', 'city_ledger', 'ap')
         AND status <> 'voided'
       ORDER BY bill_date ASC
       LIMIT 2000`,
      [propertyId],
    );
  } else if (reportId === "gst_sales") {
    rows = await queryParams(
      `SELECT 'folio'::text AS source,
              COALESCE(SUM(net_amount), 0) AS taxable_nu,
              COALESCE(SUM(gst_amount), 0) AS gst_nu,
              COALESCE(SUM(total_amount), 0) AS total_nu
       FROM v2.folio_lines
       WHERE property_id = $1::uuid
         AND (created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT 'pos'::text AS source,
              COALESCE(SUM(net_amount), 0) AS taxable_nu,
              COALESCE(SUM(gst_amount), 0) AS gst_nu,
              COALESCE(SUM(total_amount), 0) AS total_nu
       FROM v2.pos_orders
       WHERE property_id = $1::uuid
         AND status = 'settled'
         AND coalesce(business_date, (created_at AT TIME ZONE 'Asia/Thimphu')::date)
             BETWEEN $2::date AND $3::date`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "gst_purchase") {
    rows = await queryParams(
      `SELECT bill_no, bill_date::text AS bill_date, supplier_name,
              taxable_btn, gst_btn, grand_total_btn
       FROM v2.procurement_bills
       WHERE property_id = $1::uuid
         AND bill_date BETWEEN $2::date AND $3::date
         AND status <> 'voided'
       ORDER BY bill_date
       LIMIT 2000`,
      [propertyId, bounds.from, bounds.to],
    );
  } else if (reportId === "trial_balance") {
    rows = await queryParams(
      `SELECT 'folio_charges'::text AS account,
              COALESCE(SUM(total_amount), 0) AS debit,
              0::numeric AS credit
       FROM v2.folio_lines
       WHERE property_id = $1::uuid
         AND (created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT 'folio_payments'::text AS account,
              0::numeric AS debit,
              COALESCE(SUM(amount), 0) AS credit
       FROM v2.payments
       WHERE property_id = $1::uuid
         AND (created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT 'pos_settled'::text AS account,
              COALESCE(SUM(total_amount), 0) AS debit,
              0::numeric AS credit
       FROM v2.pos_orders
       WHERE property_id = $1::uuid
         AND status = 'settled'
         AND coalesce(business_date, (created_at AT TIME ZONE 'Asia/Thimphu')::date)
             BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT 'purchases'::text AS account,
              0::numeric AS debit,
              COALESCE(SUM(grand_total_btn), 0) AS credit
       FROM v2.procurement_bills
       WHERE property_id = $1::uuid
         AND bill_date BETWEEN $2::date AND $3::date
         AND status <> 'voided'`,
      [propertyId, bounds.from, bounds.to],
    );
  } else {
    return {
      ok: false,
      error: `Unknown reportId ${input.reportId}`,
      code: "UNKNOWN_REPORT",
    };
  }

  return {
    ok: true,
    data: {
      reportId,
      from: bounds.from,
      to: bounds.to,
      rows,
      source: "postgres" as const,
    },
  };
});

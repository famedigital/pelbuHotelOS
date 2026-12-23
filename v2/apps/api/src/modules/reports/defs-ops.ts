/**
 * Tax, POS and stock reports.
 * GST taxable value = net + service charge (DRC: GST is charged on the SC-inclusive amount).
 */
import { queryParams } from "@hos-v2/db";
import {
  DEPARTMENT_LABEL,
  departmentForLine,
  type ReportColumn,
  type ReportRow,
} from "@hos-v2/domain/reports";
import { SQL_LIMIT, defineReport, num, round2, shapeRows, sumBy } from "./engine.js";

const POS_DAY = `COALESCE(o.business_date, (o.created_at AT TIME ZONE 'Asia/Thimphu')::date)`;

// ---------------------------------------------------------------------------
const gstSalesCols: ReportColumn[] = [
  { key: "source", label: "Source", type: "text" },
  { key: "department", label: "Department", type: "text", width: 30 },
  { key: "net", label: "Net", type: "money", total: true },
  { key: "sc", label: "Service charge", type: "money", total: true },
  { key: "taxable", label: "Taxable value", type: "money", total: true },
  { key: "gst", label: "GST", type: "money", total: true },
  { key: "total", label: "Gross", type: "money", total: true },
];

defineReport({
  meta: {
    id: "gst_sales",
    title: "GST output (sales) summary",
    description:
      "Output GST on everything posted in the period: folio charges by department plus POS bills. Payments, deposits and opening balances are excluded; room-charged POS bills count once.",
    category: "tax",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: gstSalesCols,
  },
  async run({ propertyId, range }) {
    const folio = await queryParams<{ kind: string; description: string; net: string; sc: string; gst: string; total: string }>(
      `SELECT l.kind, l.description, SUM(l.net_amount) AS net, SUM(l.sc_amount) AS sc,
              SUM(l.gst_amount) AS gst, SUM(l.total_amount) AS total
       FROM v2.folio_lines l
       WHERE l.property_id = $1::uuid
         AND l.business_date BETWEEN $2::date AND $3::date
         AND l.kind NOT IN ('payment', 'deposit', 'opening_balance')
         AND NOT EXISTS (SELECT 1 FROM v2.pos_payments pp WHERE pp.folio_line_id = l.id)
       GROUP BY l.kind, l.description`,
      [propertyId, range.from, range.to],
    );
    const pos = await queryParams<{ net: string; sc: string; gst: string; total: string; n: number }>(
      `SELECT COALESCE(SUM(o.net_amount), 0) AS net, COALESCE(SUM(o.sc_amount), 0) AS sc,
              COALESCE(SUM(o.gst_amount), 0) AS gst, COALESCE(SUM(o.total_amount), 0) AS total,
              COUNT(*)::int AS n
       FROM v2.pos_orders o
       WHERE o.property_id = $1::uuid AND o.status = 'settled'
         AND ${POS_DAY} BETWEEN $2::date AND $3::date`,
      [propertyId, range.from, range.to],
    );
    const acc = new Map<string, { net: number; sc: number; gst: number; total: number }>();
    for (const r of folio) {
      const d = departmentForLine(r.kind, r.description);
      if (d === "non_revenue") continue;
      const k = DEPARTMENT_LABEL[d];
      const cur = acc.get(k) ?? { net: 0, sc: 0, gst: 0, total: 0 };
      cur.net += num(r.net);
      cur.sc += num(r.sc);
      cur.gst += num(r.gst);
      cur.total += num(r.total);
      acc.set(k, cur);
    }
    const rows: ReportRow[] = [...acc.entries()].map(([department, v]) => ({
      source: "Front office",
      department,
      net: round2(v.net),
      sc: round2(v.sc),
      taxable: round2(v.net + v.sc),
      gst: round2(v.gst),
      total: round2(v.total),
    }));
    const p = pos[0];
    if (p && p.n > 0) {
      rows.push({
        source: "POS",
        department: DEPARTMENT_LABEL.fnb,
        net: round2(num(p.net)),
        sc: round2(num(p.sc)),
        taxable: round2(num(p.net) + num(p.sc)),
        gst: round2(num(p.gst)),
        total: round2(num(p.total)),
      });
    }
    return {
      rows,
      kpis: [
        { key: "taxable", label: "Taxable value", type: "money", value: sumBy(rows, "taxable") },
        { key: "gst", label: "Output GST", type: "money", value: sumBy(rows, "gst") },
        { key: "sc", label: "Service charge", type: "money", value: sumBy(rows, "sc") },
      ],
      chart: { kind: "bar", x: "department", series: ["gst"] },
    };
  },
});

// ---------------------------------------------------------------------------
const gstPurchaseCols: ReportColumn[] = [
  { key: "bill_date", label: "Bill date", type: "date" },
  { key: "bill_no", label: "Bill", type: "text" },
  { key: "supplier", label: "Supplier", type: "text", width: 28 },
  { key: "supplier_tpn", label: "Supplier TPN", type: "text" },
  { key: "taxable", label: "Taxable", type: "money", total: true },
  { key: "gst", label: "Input GST", type: "money", total: true },
  { key: "non_taxable", label: "Non-taxable", type: "money", total: true },
  { key: "total", label: "Bill total", type: "money", total: true },
];

defineReport({
  meta: {
    id: "gst_purchase",
    title: "GST input (purchases) register",
    description: "Purchase bills in the period with input GST. Bills without a supplier TPN cannot be claimed.",
    category: "tax",
    tier: "finance",
    rangeKind: "range",
    compare: true,
    columns: gstPurchaseCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT bill_date::text AS bill_date, bill_no, supplier_name AS supplier, supplier_tpn,
              taxable_btn AS taxable, gst_btn AS gst, non_taxable_btn AS non_taxable,
              grand_total_btn AS total
       FROM v2.procurement_bills
       WHERE property_id = $1::uuid
         AND bill_date BETWEEN $2::date AND $3::date
         AND status NOT IN ('void', 'voided') AND voided_at IS NULL
       ORDER BY bill_date, bill_no
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(gstPurchaseCols, raw);
    const noTpn = rows.filter((r) => !r.supplier_tpn && num(r.gst) > 0);
    return {
      rows,
      kpis: [
        { key: "gst", label: "Input GST", type: "money", value: sumBy(rows, "gst") },
        { key: "claimable", label: "Claimable (has TPN)", type: "money", value: round2(sumBy(rows, "gst") - sumBy(noTpn, "gst")) },
        { key: "bills", label: "Bills", type: "int", value: rows.length },
      ],
      chart: null,
      notes: noTpn.length ? [`${noTpn.length} bill(s) carry GST but no supplier TPN.`] : [],
    };
  },
});

// ---------------------------------------------------------------------------
const docCols: ReportColumn[] = [
  { key: "doc_no", label: "Document", type: "text" },
  { key: "kind", label: "Type", type: "text" },
  { key: "issued", label: "Issued", type: "date" },
  { key: "status", label: "Status", type: "text" },
  { key: "party", label: "Billed to", type: "text", width: 28 },
  { key: "stay_ref", label: "Stay", type: "text" },
  { key: "amount", label: "Amount", type: "money", total: true },
  { key: "tender", label: "Tender", type: "text" },
  { key: "settlement_status", label: "Settlement", type: "text" },
  { key: "void_reason", label: "Void reason", type: "text" },
];

/** Missing serials inside each prefix (e.g. INV-2026-) between the lowest and highest seen. */
export function serialGaps(docNos: string[]): string[] {
  const byPrefix = new Map<string, { width: number; nums: Set<number> }>();
  for (const d of docNos) {
    const m = /^(.*?)(\d+)$/.exec(d);
    if (!m) continue;
    const entry = byPrefix.get(m[1]!) ?? { width: m[2]!.length, nums: new Set<number>() };
    entry.nums.add(Number(m[2]));
    byPrefix.set(m[1]!, entry);
  }
  const gaps: string[] = [];
  for (const [prefix, { width, nums }] of byPrefix) {
    const sorted = [...nums].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      for (let n = sorted[i - 1]! + 1; n < sorted[i]!; n++) {
        gaps.push(`${prefix}${String(n).padStart(width, "0")}`);
        if (gaps.length >= 50) return gaps;
      }
    }
  }
  return gaps;
}

defineReport({
  meta: {
    id: "fiscal_doc_register",
    title: "Tax invoice & receipt register",
    description:
      "Every fiscal document issued in the period with status and amount, plus a serial gap check (gapless numbering).",
    category: "tax",
    tier: "daily",
    rangeKind: "range",
    compare: false,
    columns: docCols,
    drillKey: "booking_id",
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT doc_no, kind, (created_at AT TIME ZONE 'Asia/Thimphu')::date::text AS issued, status,
              COALESCE(party, guest_name) AS party, stay_ref, amount, tender,
              settlement_status, void_reason, booking_id::text AS booking_id
       FROM v2.fiscal_docs
       WHERE property_id = $1::uuid
         AND (created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date
       ORDER BY doc_no
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(docCols, raw, ["booking_id"]);
    const live = rows.filter((r) => r.status !== "void");
    const gaps = serialGaps(rows.map((r) => String(r.doc_no ?? "")));
    return {
      rows,
      kpis: [
        { key: "issued", label: "Documents", type: "int", value: rows.length },
        { key: "amount", label: "Amount (excl. void)", type: "money", value: sumBy(live, "amount") },
        { key: "voids", label: "Voided", type: "int", value: rows.length - live.length },
        { key: "gaps", label: "Serial gaps", type: "int", value: gaps.length },
      ],
      chart: null,
      notes: gaps.length ? [`Missing serials in this period: ${gaps.join(", ")}`] : [],
    };
  },
});

// ---------------------------------------------------------------------------
const posSalesCols: ReportColumn[] = [
  { key: "business_date", label: "Business date", type: "date" },
  { key: "bills", label: "Bills", type: "int", total: true },
  { key: "covers", label: "Covers", type: "int", total: true },
  { key: "net", label: "Net", type: "money", total: true },
  { key: "discount", label: "Discount", type: "money", total: true },
  { key: "sc", label: "Service charge", type: "money", total: true },
  { key: "gst", label: "GST", type: "money", total: true },
  { key: "total", label: "Gross", type: "money", total: true },
  { key: "avg_check", label: "Average bill", type: "money" },
];

defineReport({
  meta: {
    id: "pos_sales",
    title: "POS sales by day",
    description: "Settled POS bills per business date with covers, discounts, tax and average bill.",
    category: "fnb",
    tier: "fnb",
    rangeKind: "range",
    compare: true,
    columns: posSalesCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT ${POS_DAY}::text AS business_date,
              COUNT(*)::int AS bills, COALESCE(SUM(o.covers), 0)::int AS covers,
              SUM(o.net_amount) AS net, SUM(COALESCE(o.discount_amount, 0)) AS discount,
              SUM(o.sc_amount) AS sc, SUM(o.gst_amount) AS gst, SUM(o.total_amount) AS total,
              ROUND(SUM(o.total_amount) / NULLIF(COUNT(*), 0), 2) AS avg_check
       FROM v2.pos_orders o
       WHERE o.property_id = $1::uuid AND o.status = 'settled'
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       GROUP BY 1
       ORDER BY 1`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(posSalesCols, raw);
    const bills = sumBy(rows, "bills");
    const total = sumBy(rows, "total");
    return {
      rows,
      kpis: [
        { key: "net", label: "Net sales", type: "money", value: sumBy(rows, "net") },
        { key: "bills", label: "Bills", type: "int", value: bills },
        { key: "covers", label: "Covers", type: "int", value: sumBy(rows, "covers") },
        { key: "avg", label: "Average bill", type: "money", value: bills ? round2(total / bills) : 0 },
      ],
      chart: { kind: "bar", x: "business_date", series: ["net"] },
    };
  },
});

// ---------------------------------------------------------------------------
const itemCols: ReportColumn[] = [
  { key: "item", label: "Item", type: "text", width: 30 },
  { key: "station", label: "Station", type: "text" },
  { key: "qty", label: "Qty sold", type: "qty", total: true },
  { key: "sales", label: "Sales (net)", type: "money", total: true },
  { key: "unit_cost", label: "Unit cost", type: "money" },
  { key: "cost", label: "Cost of sales", type: "money", total: true },
  { key: "cost_pct", label: "Cost %", type: "pct" },
  { key: "share_pct", label: "Share of sales", type: "pct" },
];

defineReport({
  meta: {
    id: "pos_items",
    title: "Item sales & food cost",
    description:
      "Items sold on settled bills ranked by sales, with menu cost price, cost of sales and cost %. Items without a cost price show 0 cost.",
    category: "fnb",
    tier: "fnb",
    rangeKind: "range",
    compare: false,
    columns: itemCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams<Record<string, unknown> & { sales: string }>(
      `SELECT l.item_name AS item, MAX(l.station) AS station,
              SUM(l.qty) AS qty, SUM(l.line_net) AS sales,
              COALESCE(MAX(mi.cost_price), 0) AS unit_cost,
              ROUND(SUM(l.qty) * COALESCE(MAX(mi.cost_price), 0), 2) AS cost
       FROM v2.pos_order_lines l
       JOIN v2.pos_orders o ON o.id = l.order_id
       LEFT JOIN v2.menu_items mi ON mi.id = l.menu_item_id
       WHERE l.property_id = $1::uuid AND l.voided = false AND o.status = 'settled'
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       GROUP BY l.item_name
       ORDER BY SUM(l.line_net) DESC
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const salesTotal = raw.reduce((s, r) => s + num(r.sales), 0);
    const rows = shapeRows(
      itemCols,
      raw.map((r) => ({
        ...r,
        cost_pct: num(r.sales) ? round2((num(r.cost) / num(r.sales)) * 100) : 0,
        share_pct: salesTotal ? round2((num(r.sales) / salesTotal) * 100) : 0,
      })),
    );
    const sales = sumBy(rows, "sales");
    const cost = sumBy(rows, "cost");
    const uncosted = rows.filter((r) => num(r.unit_cost) === 0).length;
    return {
      rows,
      kpis: [
        { key: "sales", label: "Item sales", type: "money", value: sales },
        { key: "cost", label: "Cost of sales", type: "money", value: cost },
        { key: "cost_pct", label: "Food & beverage cost %", type: "pct", value: sales ? round2((cost / sales) * 100) : 0 },
        { key: "items", label: "Items sold", type: "int", value: rows.length },
      ],
      chart: { kind: "bar", x: "item", series: ["sales"] },
      notes: uncosted ? [`${uncosted} item(s) have no cost price on the menu, so cost % is understated.`] : [],
    };
  },
});

// ---------------------------------------------------------------------------
const voidCols: ReportColumn[] = [
  { key: "business_date", label: "Business date", type: "date" },
  { key: "type", label: "Type", type: "text" },
  { key: "ref", label: "Bill / item", type: "text", width: 28 },
  { key: "amount", label: "Amount", type: "money", total: true },
  { key: "reason", label: "Reason", type: "text", width: 30 },
  { key: "by", label: "By", type: "text" },
];

defineReport({
  meta: {
    id: "pos_voids_discounts",
    title: "Voids & discounts (POS)",
    description: "Voided bills, voided lines and discounts given, with reason and staff.",
    category: "fnb",
    tier: "fnb",
    rangeKind: "range",
    compare: true,
    columns: voidCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT ${POS_DAY}::text AS business_date, 'Bill void' AS type,
              COALESCE(o.invoice_no, o.table_label, left(o.id::text, 8)) AS ref,
              o.total_amount AS amount, o.void_reason AS reason, s.display_name AS by
       FROM v2.pos_orders o
       LEFT JOIN v2.staff s ON s.id = o.voided_by_staff_id
       WHERE o.property_id = $1::uuid AND o.status = 'void'
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT ${POS_DAY}::text, 'Line void', l.item_name, l.line_net, l.void_reason, s.display_name
       FROM v2.pos_order_lines l
       JOIN v2.pos_orders o ON o.id = l.order_id
       LEFT JOIN v2.staff s ON s.id = l.voided_by_staff_id
       WHERE l.property_id = $1::uuid AND l.voided = true AND o.status <> 'void'
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT ${POS_DAY}::text, 'Discount',
              COALESCE(o.invoice_no, o.table_label, left(o.id::text, 8)),
              o.discount_amount, NULL, s.display_name
       FROM v2.pos_orders o
       LEFT JOIN v2.staff s ON s.id = o.settled_by_staff_id
       WHERE o.property_id = $1::uuid AND o.status = 'settled'
         AND COALESCE(o.discount_amount, 0) > 0
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       ORDER BY 1 DESC, 2
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(voidCols, raw);
    const by = (t: string) => sumBy(rows.filter((r) => r.type === t), "amount");
    return {
      rows,
      kpis: [
        { key: "bill_voids", label: "Bills voided", type: "money", value: by("Bill void") },
        { key: "line_voids", label: "Lines voided", type: "money", value: by("Line void") },
        { key: "discounts", label: "Discounts", type: "money", value: by("Discount") },
        { key: "count", label: "Events", type: "int", value: rows.length },
      ],
      chart: null,
    };
  },
});

// ---------------------------------------------------------------------------
const purchaseCols: ReportColumn[] = [
  { key: "bill_date", label: "Bill date", type: "date" },
  { key: "bill_no", label: "Bill", type: "text" },
  { key: "supplier", label: "Supplier", type: "text", width: 28 },
  { key: "category", label: "Category", type: "text" },
  { key: "department", label: "Department", type: "text" },
  { key: "taxable", label: "Taxable", type: "money", total: true },
  { key: "gst", label: "GST", type: "money", total: true },
  { key: "non_taxable", label: "Non-taxable", type: "money", total: true },
  { key: "total", label: "Total", type: "money", total: true },
  { key: "payment_mode", label: "Paid by", type: "text" },
];

defineReport({
  meta: {
    id: "purchase_register",
    title: "Purchase register",
    description: "All purchase bills in the period (voided bills excluded) by supplier, category and department.",
    category: "accounting",
    tier: "stock",
    rangeKind: "range",
    compare: true,
    columns: purchaseCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT bill_date::text AS bill_date, bill_no, supplier_name AS supplier, category, department,
              taxable_btn AS taxable, gst_btn AS gst, non_taxable_btn AS non_taxable,
              grand_total_btn AS total, payment_mode
       FROM v2.procurement_bills
       WHERE property_id = $1::uuid
         AND bill_date BETWEEN $2::date AND $3::date
         AND status NOT IN ('void', 'voided') AND voided_at IS NULL
       ORDER BY bill_date DESC, bill_no
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(purchaseCols, raw);
    return {
      rows,
      kpis: [
        { key: "total", label: "Purchases", type: "money", value: sumBy(rows, "total") },
        { key: "gst", label: "Input GST", type: "money", value: sumBy(rows, "gst") },
        { key: "credit", label: "On credit", type: "money", value: sumBy(rows.filter((r) => r.payment_mode === "credit"), "total") },
        { key: "bills", label: "Bills", type: "int", value: rows.length },
      ],
      chart: { kind: "bar", x: "category", series: ["total"] },
    };
  },
});

// ---------------------------------------------------------------------------
const valuationCols: ReportColumn[] = [
  { key: "code", label: "Code", type: "text" },
  { key: "name", label: "Item", type: "text", width: 30 },
  { key: "category", label: "Category", type: "text" },
  { key: "department", label: "Department", type: "text" },
  { key: "base_uom", label: "Unit", type: "text" },
  { key: "on_hand", label: "On hand", type: "qty" },
  { key: "unit_cost", label: "Unit cost", type: "money" },
  { key: "value", label: "Value", type: "money", total: true },
  { key: "reorder_level", label: "Reorder at", type: "qty" },
  { key: "below_reorder", label: "Reorder?", type: "text" },
];

defineReport({
  meta: {
    id: "stock_valuation",
    title: "Stock valuation (on hand now)",
    description: "Current on-hand quantity × cost per base unit for every active item, with reorder flags.",
    category: "stock",
    tier: "stock",
    rangeKind: "as_of",
    compare: false,
    columns: valuationCols,
  },
  async run({ propertyId }) {
    const raw = await queryParams(
      `SELECT code, name, category, department, base_uom,
              on_hand_qty AS on_hand, cost_per_base AS unit_cost,
              ROUND(on_hand_qty * cost_per_base, 2) AS value, reorder_level,
              CASE WHEN reorder_level IS NOT NULL AND on_hand_qty <= reorder_level THEN 'Yes' ELSE '' END AS below_reorder
       FROM v2.inventory_skus
       WHERE property_id = $1::uuid AND active = true
       ORDER BY ROUND(on_hand_qty * cost_per_base, 2) DESC, name
       LIMIT ${SQL_LIMIT}`,
      [propertyId],
    );
    const rows = shapeRows(valuationCols, raw);
    return {
      rows,
      kpis: [
        { key: "value", label: "Stock value", type: "money", value: sumBy(rows, "value") },
        { key: "items", label: "Active items", type: "int", value: rows.length },
        { key: "reorder", label: "At or below reorder", type: "int", value: rows.filter((r) => r.below_reorder === "Yes").length },
      ],
      chart: null,
      notes: ["Valuation is the live on-hand quantity; it does not rewind to the as-of date."],
    };
  },
});

// ---------------------------------------------------------------------------
const movementCols: ReportColumn[] = [
  { key: "date", label: "Date", type: "date" },
  { key: "code", label: "Code", type: "text" },
  { key: "name", label: "Item", type: "text", width: 28 },
  { key: "kind", label: "Movement", type: "text" },
  { key: "qty", label: "Qty", type: "qty" },
  { key: "unit_cost", label: "Unit cost", type: "money" },
  { key: "value", label: "Value", type: "money", total: true },
  { key: "ref_type", label: "Source", type: "text" },
  { key: "note", label: "Note", type: "text", width: 28 },
  { key: "by", label: "By", type: "text" },
];

defineReport({
  meta: {
    id: "stock_movements",
    title: "Stock movements",
    description: "Every stock in/out in the period (receipts, issues, sales, returns, counts, journals).",
    category: "stock",
    tier: "stock",
    rangeKind: "range",
    compare: false,
    columns: movementCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT (m.created_at AT TIME ZONE 'Asia/Thimphu')::date::text AS date, s.code, s.name, m.kind,
              m.qty_delta AS qty, m.unit_cost, ROUND(m.qty_delta * COALESCE(m.unit_cost, 0), 2) AS value,
              m.ref_type, m.note, st.display_name AS by
       FROM v2.stock_movements m
       JOIN v2.inventory_skus s ON s.id = m.sku_id
       LEFT JOIN v2.staff st ON st.id = m.created_by_staff_id
       WHERE m.property_id = $1::uuid
         AND (m.created_at AT TIME ZONE 'Asia/Thimphu')::date BETWEEN $2::date AND $3::date
       ORDER BY m.created_at DESC
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(movementCols, raw);
    return {
      rows,
      kpis: [
        { key: "in", label: "Value in", type: "money", value: sumBy(rows.filter((r) => num(r.qty) > 0), "value") },
        { key: "out", label: "Value out", type: "money", value: sumBy(rows.filter((r) => num(r.qty) < 0), "value") },
        { key: "moves", label: "Movements", type: "int", value: rows.length },
      ],
      chart: null,
    };
  },
});

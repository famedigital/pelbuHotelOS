/**
 * Front-office and finance reports: revenue, room statistics, tenders, day closes,
 * ledgers and aging. Revenue/occupancy use folio_lines.service_date; ledgers and
 * collections use the posting business_date.
 */
import { queryParams } from "@hos-v2/db";
import {
  DEPARTMENT_LABEL,
  DEPARTMENT_ORDER,
  departmentForLine,
  type Department,
  type ReportColumn,
  type ReportRow,
} from "@hos-v2/domain/reports";
import {
  BACKFILL_NOTE,
  SQL_LIMIT,
  defineReport,
  num,
  round2,
  shapeRows,
  sumBy,
} from "./engine.js";

const THIMPHU_DAY = `(o.created_at AT TIME ZONE 'Asia/Thimphu')::date`;

/** Folio segment by the booking state now: agent folio = city ledger, not arrived = deposits. */
const SEGMENT_SQL = `CASE
  WHEN f.payer_type = 'agent' THEN 'city'
  WHEN b.status IN ('confirmed', 'held') THEN 'deposit'
  WHEN b.status = 'checked_in' THEN 'guest_in_house'
  ELSE 'guest_departed'
END`;

const SEGMENT_LABEL: Record<string, string> = {
  guest_in_house: "Guest ledger · in house",
  guest_departed: "Guest ledger · departed, unsettled",
  city: "City ledger · agents",
  deposit: "Deposit ledger · not arrived",
};
const SEGMENT_ORDER = ["guest_in_house", "guest_departed", "city", "deposit"];

async function backfillNote(
  propertyId: string,
  column: "business_date" | "service_date",
  from: string,
  to: string,
): Promise<string[]> {
  const rows = await queryParams<{ hit: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM v2.folio_lines
       WHERE property_id = $1::uuid AND date_source = 'backfill'
         AND ${column} BETWEEN $2::date AND $3::date
     ) AS hit`,
    [propertyId, from, to],
  );
  return rows[0]?.hit ? [BACKFILL_NOTE] : [];
}

// ---------------------------------------------------------------------------
const revenueCols: ReportColumn[] = [
  { key: "department", label: "Department", type: "text", width: 34 },
  { key: "lines", label: "Postings", type: "int", total: true },
  { key: "net", label: "Net revenue", type: "money", total: true },
  { key: "sc", label: "Service charge", type: "money", total: true },
  { key: "gst", label: "GST", type: "money", total: true },
  { key: "total", label: "Gross", type: "money", total: true },
  { key: "share_pct", label: "Share of net", type: "pct" },
];

defineReport({
  meta: {
    id: "revenue_by_department",
    title: "Revenue by department",
    description:
      "Net revenue, service charge and GST by department for the nights consumed in the period (folio + POS, no double count of room-charged POS bills).",
    category: "revenue",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: revenueCols,
  },
  async run({ propertyId, range }) {
    const folio = await queryParams<{
      kind: string;
      description: string;
      net: string;
      sc: string;
      gst: string;
      total: string;
      lines: number;
    }>(
      `SELECT l.kind, l.description,
              SUM(l.net_amount) AS net, SUM(l.sc_amount) AS sc,
              SUM(l.gst_amount) AS gst, SUM(l.total_amount) AS total,
              COUNT(*)::int AS lines
       FROM v2.folio_lines l
       WHERE l.property_id = $1::uuid
         AND l.service_date BETWEEN $2::date AND $3::date
         AND l.kind NOT IN ('payment', 'deposit', 'opening_balance')
         AND NOT EXISTS (SELECT 1 FROM v2.pos_payments pp WHERE pp.folio_line_id = l.id)
       GROUP BY l.kind, l.description`,
      [propertyId, range.from, range.to],
    );
    const pos = await queryParams<{ net: string; sc: string; gst: string; total: string; lines: number }>(
      `SELECT COALESCE(SUM(o.net_amount), 0) AS net, COALESCE(SUM(o.sc_amount), 0) AS sc,
              COALESCE(SUM(o.gst_amount), 0) AS gst, COALESCE(SUM(o.total_amount), 0) AS total,
              COUNT(*)::int AS lines
       FROM v2.pos_orders o
       WHERE o.property_id = $1::uuid AND o.status = 'settled'
         AND COALESCE(o.business_date, ${THIMPHU_DAY}) BETWEEN $2::date AND $3::date`,
      [propertyId, range.from, range.to],
    );

    const acc = new Map<Department, { lines: number; net: number; sc: number; gst: number; total: number }>();
    const add = (d: Department, r: { lines: number; net: unknown; sc: unknown; gst: unknown; total: unknown }) => {
      const cur = acc.get(d) ?? { lines: 0, net: 0, sc: 0, gst: 0, total: 0 };
      cur.lines += r.lines;
      cur.net += num(r.net);
      cur.sc += num(r.sc);
      cur.gst += num(r.gst);
      cur.total += num(r.total);
      acc.set(d, cur);
    };
    for (const r of folio) add(departmentForLine(r.kind, r.description), r);
    if (pos[0] && pos[0].lines > 0) add("fnb", pos[0]);

    const revenueDepts = DEPARTMENT_ORDER.filter((d) => d !== "non_revenue" && acc.has(d));
    const netTotal = revenueDepts.reduce((s, d) => s + (acc.get(d)?.net ?? 0), 0);
    const rows: ReportRow[] = revenueDepts.map((d) => {
      const v = acc.get(d)!;
      return {
        department: DEPARTMENT_LABEL[d],
        lines: v.lines,
        net: round2(v.net),
        sc: round2(v.sc),
        gst: round2(v.gst),
        total: round2(v.total),
        share_pct: netTotal ? round2((v.net / netTotal) * 100) : 0,
      };
    });
    const dept = (d: Department) => round2(acc.get(d)?.net ?? 0);
    return {
      rows,
      kpis: [
        { key: "net", label: "Net revenue", type: "money", value: round2(netTotal) },
        { key: "rooms", label: "Rooms", type: "money", value: dept("rooms") },
        { key: "fnb", label: "F&B", type: "money", value: dept("fnb") },
        { key: "other", label: "Other + misc", type: "money", value: round2(dept("other_operated") + dept("misc")) },
      ],
      chart: { kind: "donut", x: "department", series: ["net"] },
      notes: await backfillNote(propertyId, "service_date", range.from, range.to),
    };
  },
});

// ---------------------------------------------------------------------------
const roomCols: ReportColumn[] = [
  { key: "date", label: "Night", type: "date" },
  { key: "available", label: "Rooms available", type: "int", total: true },
  { key: "occupied", label: "Rooms sold", type: "int", total: true },
  { key: "occupancy_pct", label: "Occupancy", type: "pct" },
  { key: "room_revenue", label: "Room revenue (net)", type: "money", total: true },
  { key: "adr", label: "ADR", type: "money" },
  { key: "revpar", label: "RevPAR", type: "money" },
];

defineReport({
  meta: {
    id: "room_statistics",
    title: "Room statistics (occupancy · ADR · RevPAR)",
    description:
      "Night-by-night rooms sold, occupancy, average daily rate and revenue per available room. Rooms sold = assigned rooms of in-house or checked-out stays.",
    category: "revenue",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: roomCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `WITH days AS (
         SELECT generate_series($2::date, $3::date, interval '1 day')::date AS d
       ),
       inv AS (SELECT COUNT(*)::int AS n FROM v2.rooms WHERE property_id = $1::uuid),
       occ AS (
         SELECT ra.stay_date AS d, COUNT(DISTINCT ra.room_id)::int AS n
         FROM v2.room_assignments ra
         JOIN v2.booking_lines bl ON bl.id = ra.booking_line_id
         JOIN v2.bookings b ON b.id = bl.booking_id
         WHERE ra.property_id = $1::uuid AND ra.active
           AND ra.stay_date BETWEEN $2::date AND $3::date
           AND b.status IN ('checked_in', 'checked_out')
         GROUP BY 1
       ),
       rev AS (
         SELECT service_date AS d, SUM(net_amount) AS net
         FROM v2.folio_lines
         WHERE property_id = $1::uuid
           AND service_date BETWEEN $2::date AND $3::date
           AND (kind = 'room'
                OR (kind = 'adjustment' AND description ~ '^Reversal · (Night audit room|Room)'))
         GROUP BY 1
       )
       SELECT days.d::text AS date,
              inv.n AS available,
              COALESCE(occ.n, 0) AS occupied,
              CASE WHEN inv.n > 0 THEN ROUND(100.0 * COALESCE(occ.n, 0) / inv.n, 1) ELSE 0 END AS occupancy_pct,
              COALESCE(rev.net, 0) AS room_revenue,
              CASE WHEN COALESCE(occ.n, 0) > 0 THEN ROUND(COALESCE(rev.net, 0) / occ.n, 2) ELSE 0 END AS adr,
              CASE WHEN inv.n > 0 THEN ROUND(COALESCE(rev.net, 0) / inv.n, 2) ELSE 0 END AS revpar
       FROM days
       CROSS JOIN inv
       LEFT JOIN occ ON occ.d = days.d
       LEFT JOIN rev ON rev.d = days.d
       ORDER BY days.d`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(roomCols, raw);
    const available = sumBy(rows, "available");
    const sold = sumBy(rows, "occupied");
    const revenue = sumBy(rows, "room_revenue");
    return {
      rows,
      kpis: [
        { key: "occupancy", label: "Occupancy", type: "pct", value: available ? round2((sold / available) * 100) : 0 },
        { key: "adr", label: "ADR", type: "money", value: sold ? round2(revenue / sold) : 0 },
        { key: "revpar", label: "RevPAR", type: "money", value: available ? round2(revenue / available) : 0 },
        { key: "room_revenue", label: "Room revenue", type: "money", value: revenue },
        { key: "sold", label: "Room nights sold", type: "int", value: sold },
      ],
      chart: { kind: "bar", x: "date", series: ["room_revenue"] },
      notes: await backfillNote(propertyId, "service_date", range.from, range.to),
    };
  },
});

// ---------------------------------------------------------------------------
const TRANSFER_TENDERS = new Set(["room_charge", "agent_credit", "city_ledger", "agent"]);
const DIGITAL_TENDERS = new Set(["mbob", "rma_qr", "card", "bank"]);

const tenderCols: ReportColumn[] = [
  { key: "source", label: "Source", type: "text" },
  { key: "tender", label: "Tender", type: "text" },
  { key: "kind", label: "Type", type: "text" },
  { key: "count", label: "Count", type: "int", total: true },
  { key: "amount", label: "Amount", type: "money", total: true },
];

defineReport({
  meta: {
    id: "payments_by_tender",
    title: "Collections by tender",
    description:
      "Front-office payments and POS tenders by business date. Room charge / agent credit are transfers to a ledger, not cash collected.",
    category: "daily",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: tenderCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams<{ source: string; tender: string; count: number; amount: string }>(
      `SELECT 'Front office' AS source, method AS tender, COUNT(*)::int AS count, SUM(amount) AS amount
       FROM v2.payments
       WHERE property_id = $1::uuid AND business_date BETWEEN $2::date AND $3::date
       GROUP BY method
       UNION ALL
       SELECT 'POS' AS source, p.tender, COUNT(*)::int AS count, SUM(p.amount) AS amount
       FROM v2.pos_payments p
       JOIN v2.pos_orders o ON o.id = p.order_id
       WHERE p.property_id = $1::uuid AND o.status = 'settled'
         AND COALESCE(o.business_date, ${THIMPHU_DAY}) BETWEEN $2::date AND $3::date
       GROUP BY p.tender
       ORDER BY 1, 2`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(
      tenderCols,
      raw.map((r) => ({ ...r, kind: TRANSFER_TENDERS.has(r.tender) ? "Transfer to ledger" : "Collected" })),
    );
    const collected = rows.filter((r) => r.kind === "Collected");
    return {
      rows,
      kpis: [
        { key: "collected", label: "Collected", type: "money", value: sumBy(collected, "amount") },
        { key: "cash", label: "Cash", type: "money", value: sumBy(rows.filter((r) => r.tender === "cash"), "amount") },
        {
          key: "digital",
          label: "Digital (mBoB · QR · card · bank)",
          type: "money",
          value: sumBy(rows.filter((r) => DIGITAL_TENDERS.has(String(r.tender))), "amount"),
        },
        {
          key: "transfers",
          label: "Transfers to ledger",
          type: "money",
          value: sumBy(rows.filter((r) => r.kind !== "Collected"), "amount"),
        },
      ],
      chart: { kind: "bar", x: "tender", series: ["amount"] },
    };
  },
});

// ---------------------------------------------------------------------------
const closeCols: ReportColumn[] = [
  { key: "business_date", label: "Business date", type: "date" },
  { key: "occupied", label: "Rooms sold", type: "int", total: true },
  { key: "occupancy_pct", label: "Occupancy", type: "pct" },
  { key: "room_revenue", label: "Room revenue", type: "money", total: true },
  { key: "arrivals", label: "Arrivals", type: "int", total: true },
  { key: "departures", label: "Departures", type: "int", total: true },
  { key: "no_shows", label: "No-shows", type: "int", total: true },
  { key: "charges", label: "Charges posted", type: "money", total: true },
  { key: "payments", label: "Payments", type: "money", total: true },
  { key: "closing", label: "Ledger closing", type: "money" },
  { key: "variance", label: "Ledger variance", type: "money" },
  { key: "closed_by", label: "Closed by", type: "text" },
  { key: "closed_at", label: "Closed at", type: "text" },
];

defineReport({
  meta: {
    id: "day_close_history",
    title: "Night audit history (frozen day closes)",
    description:
      "Figures frozen by each night audit. A non-zero ledger variance means the opening balance no longer matches the previous night's closing.",
    category: "daily",
    tier: "daily",
    rangeKind: "range",
    compare: false,
    columns: closeCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT s.business_date::text AS business_date,
              (s.payload -> 'rooms' ->> 'occupied')::int AS occupied,
              CASE WHEN (s.payload -> 'rooms' ->> 'total')::int > 0
                   THEN ROUND(100.0 * (s.payload -> 'rooms' ->> 'occupied')::int
                              / (s.payload -> 'rooms' ->> 'total')::int, 1)
                   ELSE 0 END AS occupancy_pct,
              (s.payload -> 'rooms' ->> 'room_revenue_net')::numeric AS room_revenue,
              (s.payload -> 'movement' ->> 'arrivals')::int AS arrivals,
              (s.payload -> 'movement' ->> 'departures')::int AS departures,
              (s.payload -> 'movement' ->> 'no_shows')::int AS no_shows,
              (s.payload -> 'ledger' ->> 'charges_total')::numeric AS charges,
              (s.payload -> 'ledger' ->> 'payments_total')::numeric AS payments,
              (s.payload -> 'ledger' ->> 'closing_total')::numeric AS closing,
              (s.payload -> 'ledger_check' ->> 'variance')::numeric AS variance,
              st.display_name AS closed_by,
              to_char(s.closed_at AT TIME ZONE 'Asia/Thimphu', 'YYYY-MM-DD HH24:MI') AS closed_at
       FROM v2.day_close_snapshots s
       LEFT JOIN v2.staff st ON st.id = s.closed_by_staff_id
       WHERE s.property_id = $1::uuid AND s.business_date BETWEEN $2::date AND $3::date
       ORDER BY s.business_date DESC`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(closeCols, raw);
    const varianceDays = rows.filter((r) => Math.abs(num(r.variance)) >= 0.01).length;
    return {
      rows,
      kpis: [
        { key: "days", label: "Days closed", type: "int", value: rows.length },
        { key: "variance_days", label: "Days with ledger variance", type: "int", value: varianceDays },
        { key: "room_revenue", label: "Room revenue", type: "money", value: sumBy(rows, "room_revenue") },
      ],
      chart: { kind: "line", x: "business_date", series: ["room_revenue"] },
      notes: [
        "Frozen day closes start with the first night audit after 23 Dec 2026; earlier days have no snapshot.",
      ],
    };
  },
});

// ---------------------------------------------------------------------------
const ledgerCols: ReportColumn[] = [
  { key: "segment", label: "Ledger", type: "text", width: 30 },
  { key: "confirmation_no", label: "Booking", type: "text" },
  { key: "party", label: "Guest / agent", type: "text", width: 28 },
  { key: "check_in", label: "Arrival", type: "date" },
  { key: "check_out", label: "Departure", type: "date" },
  { key: "status", label: "Status", type: "text" },
  { key: "charges", label: "Charges", type: "money", total: true },
  { key: "payments", label: "Payments", type: "money", total: true },
  { key: "balance", label: "Balance", type: "money", total: true },
];

defineReport({
  meta: {
    id: "guest_ledger",
    title: "Guest, city & deposit ledger (balances)",
    description:
      "Every folio with a balance at the end of the as-of date, split into in-house, departed-unsettled, agent (city) and deposit ledgers.",
    category: "ledgers",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: ledgerCols,
    drillKey: "booking_id",
    filters: [
      {
        key: "segment",
        label: "Ledger",
        options: SEGMENT_ORDER.map((value) => ({ value, label: SEGMENT_LABEL[value] ?? value })),
      },
    ],
  },
  async run({ propertyId, range, filters }) {
    const raw = await queryParams<Record<string, unknown> & { segment_key: string }>(
      `SELECT ${SEGMENT_SQL} AS segment_key,
              b.id::text AS booking_id, b.confirmation_no,
              COALESCE(CASE WHEN f.payer_type = 'agent' THEN a.name END, g.full_name, a.name, '') AS party,
              b.check_in::text AS check_in, b.check_out::text AS check_out, b.status,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.kind <> 'payment'), 0) AS charges,
              COALESCE(-SUM(l.total_amount) FILTER (WHERE l.kind = 'payment'), 0) AS payments,
              SUM(l.total_amount) AS balance
       FROM v2.folio_lines l
       JOIN v2.folios f ON f.id = l.folio_id
       LEFT JOIN v2.bookings b ON b.id = f.booking_id
       LEFT JOIN v2.guests g ON g.id = COALESCE(f.guest_id, b.guest_id)
       LEFT JOIN v2.agents a ON a.id = COALESCE(f.agent_id, b.agent_id)
       WHERE l.property_id = $1::uuid AND l.business_date <= $2::date
       GROUP BY f.id, f.payer_type, b.id, b.confirmation_no, a.name, g.full_name,
                b.check_in, b.check_out, b.status
       HAVING ABS(SUM(l.total_amount)) > 0.005
       ORDER BY 1, b.check_in NULLS LAST
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.to],
    );
    const segFilter = filters.segment;
    const kept = raw
      .filter((r) => !segFilter || r.segment_key === segFilter)
      .sort((x, y) => SEGMENT_ORDER.indexOf(x.segment_key) - SEGMENT_ORDER.indexOf(y.segment_key))
      .map((r) => ({ ...r, segment: SEGMENT_LABEL[r.segment_key] ?? r.segment_key }));
    const rows = shapeRows(ledgerCols, kept, ["booking_id"]);
    const seg = (k: string) =>
      round2(
        raw
          .filter((r) => r.segment_key === k && (!segFilter || segFilter === k))
          .reduce((s, r) => s + num(r.balance), 0),
      );
    return {
      rows,
      kpis: [
        { key: "total", label: "Total open balance", type: "money", value: sumBy(rows, "balance") },
        { key: "in_house", label: "In house", type: "money", value: seg("guest_in_house") },
        { key: "departed", label: "Departed unsettled", type: "money", value: seg("guest_departed") },
        { key: "city", label: "City ledger (agents)", type: "money", value: seg("city") },
        { key: "deposit", label: "Deposits held", type: "money", value: seg("deposit") },
      ],
      chart: null,
      notes: [
        "Ledger split uses each booking's status today. Deposits show as negative balances (money held before arrival).",
        ...(await backfillNote(propertyId, "business_date", "1900-01-01", range.to)),
      ],
    };
  },
});

// ---------------------------------------------------------------------------
const movementCols: ReportColumn[] = [
  { key: "segment", label: "Ledger", type: "text", width: 34 },
  { key: "opening", label: "Opening", type: "money", total: true },
  { key: "charges", label: "Charges", type: "money", total: true },
  { key: "payments", label: "Payments", type: "money", total: true },
  { key: "closing", label: "Closing", type: "money", total: true },
];

defineReport({
  meta: {
    id: "ledger_movement",
    title: "Ledger roll-forward",
    description:
      "Opening balance + charges − payments = closing, per ledger, over the period. The hotel-standard proof that nothing was lost between days.",
    category: "ledgers",
    tier: "daily",
    rangeKind: "range",
    compare: false,
    columns: movementCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams<{ segment_key: string; opening: string; charges: string; payments: string; closing: string }>(
      `SELECT ${SEGMENT_SQL} AS segment_key,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.business_date < $2::date), 0) AS opening,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.business_date >= $2::date AND l.kind <> 'payment'), 0) AS charges,
              COALESCE(-SUM(l.total_amount) FILTER (WHERE l.business_date >= $2::date AND l.kind = 'payment'), 0) AS payments,
              COALESCE(SUM(l.total_amount), 0) AS closing
       FROM v2.folio_lines l
       JOIN v2.folios f ON f.id = l.folio_id
       LEFT JOIN v2.bookings b ON b.id = f.booking_id
       WHERE l.property_id = $1::uuid AND l.business_date <= $3::date
       GROUP BY 1`,
      [propertyId, range.from, range.to],
    );
    const ordered = [...raw]
      .sort((x, y) => SEGMENT_ORDER.indexOf(x.segment_key) - SEGMENT_ORDER.indexOf(y.segment_key))
      .map((r) => ({ ...r, segment: SEGMENT_LABEL[r.segment_key] ?? r.segment_key }));
    const rows = shapeRows(movementCols, ordered);
    const opening = sumBy(rows, "opening");
    const charges = sumBy(rows, "charges");
    const payments = sumBy(rows, "payments");
    const closing = sumBy(rows, "closing");
    const proof = round2(opening + charges - payments - closing);
    return {
      rows,
      kpis: [
        { key: "opening", label: "Opening", type: "money", value: opening },
        { key: "charges", label: "Charges", type: "money", value: charges },
        { key: "payments", label: "Payments", type: "money", value: payments },
        { key: "closing", label: "Closing", type: "money", value: closing },
        { key: "proof", label: "Out of balance", type: "money", value: proof },
      ],
      chart: null,
      notes: await backfillNote(propertyId, "business_date", range.from, range.to),
    };
  },
});

// ---------------------------------------------------------------------------
const arCols: ReportColumn[] = [
  { key: "agent", label: "Agent", type: "text", width: 30 },
  { key: "folios", label: "Folios", type: "int", total: true },
  { key: "in_house", label: "Not yet departed", type: "money", total: true },
  { key: "d0_30", label: "0–30 days", type: "money", total: true },
  { key: "d31_60", label: "31–60", type: "money", total: true },
  { key: "d61_90", label: "61–90", type: "money", total: true },
  { key: "d90p", label: "90+", type: "money", total: true },
  { key: "total", label: "Total due", type: "money", total: true },
  { key: "credit_limit", label: "Credit limit", type: "money" },
];

defineReport({
  meta: {
    id: "ar_aging",
    title: "Receivables aging (agents · city ledger)",
    description: "Open agent folio balances by days since departure, with each agent's credit limit.",
    category: "ledgers",
    tier: "finance",
    rangeKind: "as_of",
    compare: false,
    columns: arCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `WITH bal AS (
         SELECT COALESCE(a.name, '(no agent)') AS agent, a.credit_limit, f.id, b.check_out,
                SUM(l.total_amount) AS bal
         FROM v2.folio_lines l
         JOIN v2.folios f ON f.id = l.folio_id
         LEFT JOIN v2.bookings b ON b.id = f.booking_id
         LEFT JOIN v2.agents a ON a.id = COALESCE(f.agent_id, b.agent_id)
         WHERE l.property_id = $1::uuid AND l.business_date <= $2::date AND f.payer_type = 'agent'
         GROUP BY a.name, a.credit_limit, f.id, b.check_out
         HAVING SUM(l.total_amount) > 0.005
       )
       SELECT agent, MAX(credit_limit) AS credit_limit, COUNT(*)::int AS folios,
              COALESCE(SUM(bal) FILTER (WHERE check_out IS NULL OR check_out > $2::date), 0) AS in_house,
              COALESCE(SUM(bal) FILTER (WHERE $2::date - check_out BETWEEN 0 AND 30), 0) AS d0_30,
              COALESCE(SUM(bal) FILTER (WHERE $2::date - check_out BETWEEN 31 AND 60), 0) AS d31_60,
              COALESCE(SUM(bal) FILTER (WHERE $2::date - check_out BETWEEN 61 AND 90), 0) AS d61_90,
              COALESCE(SUM(bal) FILTER (WHERE $2::date - check_out > 90), 0) AS d90p,
              SUM(bal) AS total
       FROM bal
       GROUP BY agent
       ORDER BY total DESC`,
      [propertyId, range.to],
    );
    const rows = shapeRows(arCols, raw);
    const overLimit = rows.filter((r) => num(r.credit_limit) > 0 && num(r.total) > num(r.credit_limit)).length;
    return {
      rows,
      kpis: [
        { key: "total", label: "Total receivable", type: "money", value: sumBy(rows, "total") },
        { key: "d90p", label: "Over 90 days", type: "money", value: sumBy(rows, "d90p") },
        { key: "agents", label: "Agents owing", type: "int", value: rows.length },
        { key: "over_limit", label: "Over credit limit", type: "int", value: overLimit },
      ],
      chart: { kind: "bar", x: "agent", series: ["d0_30", "d31_60", "d61_90", "d90p"] },
      notes: ["Agent credits (overpaid folios) are excluded; see the guest ledger for negative balances."],
    };
  },
});

// ---------------------------------------------------------------------------
const apCols: ReportColumn[] = [
  { key: "supplier", label: "Supplier", type: "text", width: 28 },
  { key: "bill_no", label: "Bill", type: "text" },
  { key: "bill_date", label: "Bill date", type: "date" },
  { key: "due_date", label: "Due", type: "date" },
  { key: "total", label: "Bill total", type: "money", total: true },
  { key: "paid", label: "Paid", type: "money", total: true },
  { key: "outstanding", label: "Outstanding", type: "money", total: true },
  { key: "age_days", label: "Days overdue", type: "int" },
  { key: "bucket", label: "Bucket", type: "text" },
];

defineReport({
  meta: {
    id: "ap_aging",
    title: "Payables aging (suppliers)",
    description:
      "Credit purchase bills still unpaid at the as-of date, net of supplier payments allocated to them. Age counts from the due date (bill date when no due date).",
    category: "ledgers",
    tier: "finance",
    rangeKind: "as_of",
    compare: false,
    columns: apCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `WITH paid AS (
         SELECT target_id, SUM(amount) AS paid
         FROM v2.party_allocations
         WHERE property_id = $1::uuid AND target_type = 'procurement_bill'
           AND (created_at AT TIME ZONE 'Asia/Thimphu')::date <= $2::date
         GROUP BY target_id
       )
       SELECT pb.supplier_name AS supplier, pb.bill_no, pb.bill_date::text AS bill_date,
              pb.due_date::text AS due_date, pb.grand_total_btn AS total,
              COALESCE(paid.paid, 0) AS paid,
              pb.grand_total_btn - COALESCE(paid.paid, 0) AS outstanding,
              GREATEST($2::date - COALESCE(pb.due_date, pb.bill_date), 0) AS age_days,
              CASE
                WHEN $2::date - COALESCE(pb.due_date, pb.bill_date) <= 0 THEN 'Not due'
                WHEN $2::date - COALESCE(pb.due_date, pb.bill_date) <= 30 THEN '1–30'
                WHEN $2::date - COALESCE(pb.due_date, pb.bill_date) <= 60 THEN '31–60'
                WHEN $2::date - COALESCE(pb.due_date, pb.bill_date) <= 90 THEN '61–90'
                ELSE '90+'
              END AS bucket
       FROM v2.procurement_bills pb
       LEFT JOIN paid ON paid.target_id = pb.id
       WHERE pb.property_id = $1::uuid
         AND pb.payment_mode IN ('credit', 'city_ledger', 'ap')
         AND pb.status NOT IN ('void', 'voided') AND pb.voided_at IS NULL
         AND pb.bill_date <= $2::date
         AND pb.grand_total_btn - COALESCE(paid.paid, 0) > 0.005
       ORDER BY age_days DESC, pb.bill_date
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.to],
    );
    const rows = shapeRows(apCols, raw);
    return {
      rows,
      kpis: [
        { key: "outstanding", label: "Total payable", type: "money", value: sumBy(rows, "outstanding") },
        {
          key: "overdue",
          label: "Overdue",
          type: "money",
          value: sumBy(rows.filter((r) => r.bucket !== "Not due"), "outstanding"),
        },
        { key: "d90p", label: "Over 90 days", type: "money", value: sumBy(rows.filter((r) => r.bucket === "90+"), "outstanding") },
        { key: "bills", label: "Open bills", type: "int", value: rows.length },
      ],
      chart: null,
    };
  },
});

/**
 * Night-audit pack: the ten daily reports a manager signs after the day closes.
 * Occupancy and revenue use the stay night (service_date). Ledgers, collections
 * and voids use the posting business date.
 */
import { queryParams } from "@hos-v2/db";
import {
  DEPARTMENT_LABEL,
  DEPARTMENT_ORDER,
  departmentForLine,
  flashWindows,
  type Department,
  type ReportColumn,
  type ReportRow,
} from "@hos-v2/domain/reports";
import { serialGaps } from "./defs-ops.js";
import { BACKFILL_NOTE, SQL_LIMIT, defineReport, num, round2, shapeRows, sumBy } from "./engine.js";

const POS_DAY = `COALESCE(o.business_date, (o.created_at AT TIME ZONE 'Asia/Thimphu')::date)`;
const ROOM_REVENUE = `(l.kind = 'room' OR (l.kind = 'adjustment' AND l.description ~ '^Reversal · (Night audit room|Room)'))`;
const TRANSFER = new Set(["room_charge", "agent_credit", "city_ledger", "agent"]);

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

async function backfillNote(propertyId: string, from: string, to: string): Promise<string[]> {
  const rows = await queryParams<{ hit: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM v2.folio_lines
       WHERE property_id = $1::uuid AND date_source = 'backfill'
         AND (business_date BETWEEN $2::date AND $3::date OR service_date BETWEEN $2::date AND $3::date)
     ) AS hit`,
    [propertyId, from, to],
  );
  return rows[0]?.hit ? [BACKFILL_NOTE] : [];
}

type WindowStats = {
  available: number;
  sold: number;
  room: number;
  fnb: number;
  other: number;
};

async function windowStats(propertyId: string, from: string, to: string): Promise<WindowStats> {
  const occ = await queryParams<{ available: string; sold: string; room: string }>(
    `WITH days AS (
       SELECT generate_series($2::date, $3::date, interval '1 day')::date AS d
     ),
     inv AS (SELECT COUNT(*)::int AS n FROM v2.rooms WHERE property_id = $1::uuid),
     occ AS (
       SELECT COUNT(DISTINCT (ra.room_id, ra.stay_date))::int AS n
       FROM v2.room_assignments ra
       JOIN v2.booking_lines bl ON bl.id = ra.booking_line_id
       JOIN v2.bookings b ON b.id = bl.booking_id
       WHERE ra.property_id = $1::uuid AND ra.active
         AND ra.stay_date BETWEEN $2::date AND $3::date
         AND b.status IN ('checked_in', 'checked_out')
     ),
     rev AS (
       SELECT COALESCE(SUM(l.net_amount), 0) AS net
       FROM v2.folio_lines l
       WHERE l.property_id = $1::uuid AND l.service_date BETWEEN $2::date AND $3::date
         AND ${ROOM_REVENUE}
     )
     SELECT (inv.n * (SELECT COUNT(*) FROM days))::int AS available,
            occ.n AS sold,
            rev.net AS room
     FROM inv, occ, rev`,
    [propertyId, from, to],
  );
  const folio = await queryParams<{ kind: string; description: string; net: string }>(
    `SELECT l.kind, l.description, SUM(l.net_amount) AS net
     FROM v2.folio_lines l
     WHERE l.property_id = $1::uuid
       AND l.service_date BETWEEN $2::date AND $3::date
       AND l.kind NOT IN ('payment', 'deposit', 'opening_balance')
       AND NOT EXISTS (SELECT 1 FROM v2.pos_payments pp WHERE pp.folio_line_id = l.id)
     GROUP BY l.kind, l.description`,
    [propertyId, from, to],
  );
  const pos = await queryParams<{ net: string }>(
    `SELECT COALESCE(SUM(o.net_amount), 0) AS net
     FROM v2.pos_orders o
     WHERE o.property_id = $1::uuid AND o.status = 'settled'
       AND ${POS_DAY} BETWEEN $2::date AND $3::date`,
    [propertyId, from, to],
  );
  const byDept: Record<Department, number> = { rooms: 0, fnb: 0, other_operated: 0, misc: 0, non_revenue: 0 };
  for (const r of folio) byDept[departmentForLine(r.kind, r.description)] += num(r.net);
  byDept.fnb += num(pos[0]?.net);
  const head = occ[0];
  return {
    available: num(head?.available),
    sold: num(head?.sold),
    room: round2(num(head?.room)),
    fnb: round2(byDept.fnb),
    other: round2(byDept.other_operated + byDept.misc),
  };
}

function pct(part: number, whole: number): number {
  return whole > 0 ? round2((part / whole) * 100) : 0;
}

// ---------------------------------------------------------------------------
const flashCols: ReportColumn[] = [
  { key: "metric", label: "Metric", type: "text", width: 32 },
  { key: "today", label: "Today", type: "money" },
  { key: "mtd", label: "Month to date", type: "money" },
  { key: "ytd", label: "Year to date", type: "money" },
  { key: "ly", label: "Same day last year", type: "money" },
  { key: "budget", label: "Budget", type: "money" },
];

defineReport({
  meta: {
    id: "manager_flash",
    title: "Manager's flash",
    description:
      "Occupancy, average rate, revenue per available room, and rooms / F&B / other revenue for the day, month to date, year to date and the same day last year.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: flashCols,
  },
  async run({ propertyId, range }) {
    const w = flashWindows(range.to);
    const [today, mtd, ytd, ly] = await Promise.all([
      windowStats(propertyId, w.today.from, w.today.to),
      windowStats(propertyId, w.mtd.from, w.mtd.to),
      windowStats(propertyId, w.ytd.from, w.ytd.to),
      windowStats(propertyId, w.ly.from, w.ly.to),
    ]);
    const lyEmpty = ly.available === 0 && ly.sold === 0 && ly.room === 0 && ly.fnb === 0;
    const row = (
      metric: string,
      pick: (s: WindowStats) => number,
    ): ReportRow => ({
      metric,
      today: pick(today),
      mtd: pick(mtd),
      ytd: pick(ytd),
      ly: lyEmpty ? null : pick(ly),
      budget: null,
    });
    const rows: ReportRow[] = [
      row("Rooms available", (s) => s.available),
      row("Rooms sold", (s) => s.sold),
      row("Occupancy %", (s) => pct(s.sold, s.available)),
      row("Average daily rate", (s) => (s.sold ? round2(s.room / s.sold) : 0)),
      row("Revenue per available room", (s) => (s.available ? round2(s.room / s.available) : 0)),
      row("Room revenue", (s) => s.room),
      row("F&B revenue", (s) => s.fnb),
      row("Other revenue", (s) => s.other),
      row("Total revenue", (s) => round2(s.room + s.fnb + s.other)),
    ];
    const notes = [
      "Budget is blank until a budget is entered for this property.",
      ...(lyEmpty ? ["No history for the same day last year, so that column is blank rather than zero."] : []),
      ...(await backfillNote(propertyId, w.ytd.from, range.to)),
    ];
    return {
      rows,
      kpis: [
        { key: "occupancy", label: "Occupancy today", type: "pct", value: pct(today.sold, today.available) },
        { key: "adr", label: "ADR today", type: "money", value: today.sold ? round2(today.room / today.sold) : 0 },
        { key: "revpar", label: "RevPAR today", type: "money", value: today.available ? round2(today.room / today.available) : 0 },
        { key: "revenue", label: "Revenue today", type: "money", value: round2(today.room + today.fnb + today.other) },
        { key: "mtd", label: "Revenue month to date", type: "money", value: round2(mtd.room + mtd.fnb + mtd.other) },
      ],
      chart: null,
      notes,
    };
  },
});

// ---------------------------------------------------------------------------
const detailCols: ReportColumn[] = [
  { key: "department", label: "Department", type: "text", width: 28 },
  { key: "charge_code", label: "Charge code", type: "text" },
  { key: "lines", label: "Postings", type: "int", total: true },
  { key: "net", label: "Net", type: "money", total: true },
  { key: "sc", label: "Service charge", type: "money", total: true },
  { key: "gst", label: "GST", type: "money", total: true },
  { key: "gross", label: "Gross", type: "money", total: true },
];

defineReport({
  meta: {
    id: "daily_revenue_detail",
    title: "Daily revenue by department and charge code",
    description: "Net, service charge, GST and gross for each charge code, grouped by department. Room-charged POS bills count once.",
    category: "daily",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: detailCols,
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
         AND ${POS_DAY} BETWEEN $2::date AND $3::date`,
      [propertyId, range.from, range.to],
    );
    const acc = new Map<string, { department: Department; code: string; lines: number; net: number; sc: number; gst: number; gross: number }>();
    const add = (department: Department, code: string, r: { lines: number; net: unknown; sc: unknown; gst: unknown; total: unknown }) => {
      if (department === "non_revenue") return;
      const key = `${department}|${code}`;
      const cur = acc.get(key) ?? { department, code, lines: 0, net: 0, sc: 0, gst: 0, gross: 0 };
      cur.lines += r.lines;
      cur.net += num(r.net);
      cur.sc += num(r.sc);
      cur.gst += num(r.gst);
      cur.gross += num(r.total);
      acc.set(key, cur);
    };
    for (const r of folio) add(departmentForLine(r.kind, r.description), r.kind, r);
    if (pos[0] && pos[0].lines > 0) add("fnb", "pos", pos[0]);
    const ordered = [...acc.values()].sort((a, b) => {
      const d = DEPARTMENT_ORDER.indexOf(a.department) - DEPARTMENT_ORDER.indexOf(b.department);
      return d !== 0 ? d : a.code.localeCompare(b.code);
    });
    const rows = shapeRows(
      detailCols,
      ordered.map((r) => ({
        department: DEPARTMENT_LABEL[r.department],
        charge_code: r.code,
        lines: r.lines,
        net: r.net,
        sc: r.sc,
        gst: r.gst,
        gross: r.gross,
      })),
    );
    return {
      rows,
      kpis: [
        { key: "net", label: "Net revenue", type: "money", value: sumBy(rows, "net") },
        { key: "gst", label: "GST", type: "money", value: sumBy(rows, "gst") },
        { key: "gross", label: "Gross", type: "money", value: sumBy(rows, "gross") },
      ],
      chart: null,
      notes: await backfillNote(propertyId, range.from, range.to),
    };
  },
});

// ---------------------------------------------------------------------------
const ledgerCols: ReportColumn[] = [
  { key: "segment", label: "Ledger", type: "text", width: 34 },
  { key: "opening", label: "Opening", type: "money", total: true },
  { key: "charges", label: "Charges", type: "money", total: true },
  { key: "payments", label: "Payments", type: "money", total: true },
  { key: "closing", label: "Closing", type: "money", total: true },
];

defineReport({
  meta: {
    id: "night_ledger",
    title: "Night ledger balance",
    description:
      "Guest, city and deposit ledgers for the business date: opening + charges − payments = closing. Also checks that opening matches the previous frozen close.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: ledgerCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams<{ segment_key: string; opening: string; charges: string; payments: string; closing: string }>(
      `SELECT ${SEGMENT_SQL} AS segment_key,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.business_date < $2::date), 0) AS opening,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.business_date = $2::date AND l.kind <> 'payment'), 0) AS charges,
              COALESCE(-SUM(l.total_amount) FILTER (WHERE l.business_date = $2::date AND l.kind = 'payment'), 0) AS payments,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.business_date <= $2::date), 0) AS closing
       FROM v2.folio_lines l
       JOIN v2.folios f ON f.id = l.folio_id
       LEFT JOIN v2.bookings b ON b.id = f.booking_id
       WHERE l.property_id = $1::uuid AND l.business_date <= $2::date
       GROUP BY 1`,
      [propertyId, range.to],
    );
    const ordered = [...raw]
      .sort((a, b) => SEGMENT_ORDER.indexOf(a.segment_key) - SEGMENT_ORDER.indexOf(b.segment_key))
      .map((r) => ({ ...r, segment: SEGMENT_LABEL[r.segment_key] ?? r.segment_key }));
    const rows = shapeRows(ledgerCols, ordered);
    const opening = sumBy(rows, "opening");
    const charges = sumBy(rows, "charges");
    const payments = sumBy(rows, "payments");
    const closing = sumBy(rows, "closing");
    const proof = round2(opening + charges - payments - closing);
    const prev = await queryParams<{ closing: string | null }>(
      `SELECT (payload -> 'ledger' ->> 'closing_total') AS closing
       FROM v2.day_close_snapshots
       WHERE property_id = $1::uuid AND business_date < $2::date
       ORDER BY business_date DESC
       LIMIT 1`,
      [propertyId, range.to],
    );
    const prevClosing = prev[0]?.closing == null ? null : num(prev[0].closing);
    const roll = prevClosing == null ? null : round2(opening - prevClosing);
    const notes = [
      ...(Math.abs(proof) >= 0.01 ? [`Ledger does not balance by Nu ${proof.toFixed(2)}. Do not treat the day as closed until this is explained.`] : []),
      ...(roll != null && Math.abs(roll) >= 0.01
        ? [`Opening Nu ${opening.toFixed(2)} does not match the previous close Nu ${prevClosing!.toFixed(2)} (difference Nu ${roll.toFixed(2)}).`]
        : []),
      ...(prevClosing == null ? ["No earlier frozen close, so the roll-forward from last night cannot be checked yet."] : []),
      ...(await backfillNote(propertyId, range.to, range.to)),
    ];
    return {
      rows,
      kpis: [
        { key: "opening", label: "Opening", type: "money", value: opening },
        { key: "charges", label: "Charges", type: "money", value: charges },
        { key: "payments", label: "Payments", type: "money", value: payments },
        { key: "closing", label: "Closing", type: "money", value: closing },
        { key: "proof", label: "Out of balance", type: "money", value: proof },
        { key: "roll", label: "Vs previous close", type: "money", value: roll ?? 0 },
      ],
      chart: null,
      notes,
    };
  },
});

// ---------------------------------------------------------------------------
const auditCols: ReportColumn[] = [
  { key: "confirmation_no", label: "Booking", type: "text" },
  { key: "guest", label: "Guest", type: "text", width: 24 },
  { key: "rooms", label: "Rooms", type: "text", width: 16 },
  { key: "rooms_sold", label: "Rooms sold", type: "int", total: true },
  { key: "expected", label: "Rate expected", type: "money", total: true },
  { key: "posted", label: "Room revenue posted", type: "money", total: true },
  { key: "variance", label: "Variance", type: "money", total: true },
  { key: "flag", label: "Flag", type: "text" },
];

defineReport({
  meta: {
    id: "room_revenue_audit",
    title: "Room revenue audit",
    description:
      "Each stay in house that night: rooms sold, the rate the booking schedule expects, and the room revenue posted for that night. A variance means a missed, doubled or mis-rated night.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: auditCols,
    drillKey: "booking_id",
  },
  async run({ propertyId, range }) {
    const raw = await queryParams<Record<string, unknown> & { expected: string; posted: string; rooms_sold: number }>(
      `WITH occ AS (
         SELECT bl.booking_id,
                COUNT(DISTINCT ra.room_id)::int AS rooms_sold,
                string_agg(DISTINCT r.number, ', ' ORDER BY r.number) AS rooms,
                SUM(
                  CASE
                    WHEN b.billing_mode IN ('complementary', 'room_foc', 'no_bill') THEN 0
                    ELSE COALESCE((
                      SELECT CASE
                        WHEN COALESCE(p ->> 'focReason', '') <> '' THEN 0
                        ELSE GREATEST(0, COALESCE((p ->> 'nightlyNet')::numeric, 0))
                      END
                      FROM jsonb_array_elements(
                        CASE WHEN jsonb_typeof(bl.daily_plans) = 'array' THEN bl.daily_plans ELSE '[]'::jsonb END
                      ) p
                      WHERE p ->> 'date' = $2
                      LIMIT 1
                    ), GREATEST(0, COALESCE(bl.net_amount, 0)))
                  END
                ) AS expected
         FROM v2.room_assignments ra
         JOIN v2.booking_lines bl ON bl.id = ra.booking_line_id
         JOIN v2.bookings b ON b.id = bl.booking_id
         JOIN v2.rooms r ON r.id = ra.room_id
         WHERE ra.property_id = $1::uuid AND ra.active AND ra.stay_date = $2::date
           AND b.status IN ('checked_in', 'checked_out')
         GROUP BY bl.booking_id
       ),
       posted AS (
         SELECT f.booking_id, COALESCE(SUM(l.net_amount), 0) AS posted
         FROM v2.folio_lines l
         JOIN v2.folios f ON f.id = l.folio_id
         WHERE l.property_id = $1::uuid AND l.service_date = $2::date AND ${ROOM_REVENUE}
         GROUP BY f.booking_id
       )
       SELECT b.id::text AS booking_id, b.confirmation_no,
              COALESCE(g.full_name, '') AS guest,
              COALESCE(occ.rooms, '') AS rooms,
              COALESCE(occ.rooms_sold, 0) AS rooms_sold,
              COALESCE(occ.expected, 0) AS expected,
              COALESCE(posted.posted, 0) AS posted,
              ROUND(COALESCE(posted.posted, 0) - COALESCE(occ.expected, 0), 2) AS variance
       FROM occ
       FULL OUTER JOIN posted ON posted.booking_id = occ.booking_id
       JOIN v2.bookings b ON b.id = COALESCE(occ.booking_id, posted.booking_id)
       LEFT JOIN v2.guests g ON g.id = b.guest_id
       WHERE b.property_id = $1::uuid
       ORDER BY b.confirmation_no
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.to],
    );
    const rows = shapeRows(
      auditCols,
      raw.map((r) => {
        const variance = num(r.variance);
        const sold = num(r.rooms_sold);
        let flag = "";
        if (sold === 0 && Math.abs(num(r.posted)) >= 0.01) flag = "Posted with no room sold";
        else if (sold > 0 && Math.abs(num(r.posted)) < 0.01 && num(r.expected) >= 0.01) flag = "Night not charged";
        else if (Math.abs(variance) >= 0.01) flag = "Rate differs from schedule";
        return { ...r, flag };
      }),
      ["booking_id"],
    );
    const flagged = rows.filter((r) => r.flag).length;
    return {
      rows,
      kpis: [
        { key: "sold", label: "Rooms sold", type: "int", value: sumBy(rows, "rooms_sold") },
        { key: "expected", label: "Rate expected", type: "money", value: sumBy(rows, "expected") },
        { key: "posted", label: "Posted", type: "money", value: sumBy(rows, "posted") },
        { key: "variance", label: "Variance", type: "money", value: sumBy(rows, "variance") },
        { key: "flagged", label: "Stays to check", type: "int", value: flagged },
      ],
      chart: null,
      notes: await backfillNote(propertyId, range.to, range.to),
    };
  },
});

// ---------------------------------------------------------------------------
const tenderCols: ReportColumn[] = [
  { key: "source", label: "Source", type: "text" },
  { key: "tender", label: "Tender", type: "text" },
  { key: "kind", label: "Type", type: "text" },
  { key: "count", label: "Count", type: "int", total: true },
  { key: "amount", label: "Posted", type: "money", total: true },
  { key: "counted", label: "Cashier counted", type: "money" },
  { key: "variance", label: "Variance", type: "money" },
];

defineReport({
  meta: {
    id: "tender_vs_cashier",
    title: "Collections by tender vs cashier counted",
    description:
      "Front-office and POS takings for the business date. Cash counted comes from closed drawer shifts; other tenders have no drawer count.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: tenderCols,
  },
  async run({ propertyId, range }) {
    const raw = await queryParams<{ source: string; tender: string; count: number; amount: string }>(
      `SELECT 'Front office' AS source, method AS tender, COUNT(*)::int AS count, SUM(amount) AS amount
       FROM v2.payments
       WHERE property_id = $1::uuid AND business_date = $2::date
       GROUP BY method
       UNION ALL
       SELECT 'POS', p.tender, COUNT(*)::int, SUM(p.amount)
       FROM v2.pos_payments p
       JOIN v2.pos_orders o ON o.id = p.order_id
       WHERE p.property_id = $1::uuid AND o.status = 'settled'
         AND ${POS_DAY} = $2::date
       GROUP BY p.tender
       ORDER BY 1, 2`,
      [propertyId, range.to],
    );
    const drawer = await queryParams<{ counted: string | null; expected: string | null; variance: string | null; closed: number; open: number }>(
      `SELECT
         SUM(counted_balance_btn) FILTER (WHERE status <> 'open') AS counted,
         SUM(expected_balance_btn) FILTER (WHERE status <> 'open') AS expected,
         SUM(variance_btn) FILTER (WHERE status <> 'open') AS variance,
         COUNT(*) FILTER (WHERE status <> 'open')::int AS closed,
         COUNT(*) FILTER (WHERE status = 'open')::int AS open
       FROM v2.cash_drawer_shifts
       WHERE property_id = $1::uuid
         AND (opened_at AT TIME ZONE 'Asia/Thimphu')::date = $2::date`,
      [propertyId, range.to],
    );
    const d = drawer[0];
    const cashPosted = raw.filter((r) => r.tender === "cash").reduce((s, r) => s + num(r.amount), 0);
    const rows = shapeRows(
      tenderCols,
      raw.map((r) => {
        const counted = r.tender === "cash" && d && d.closed > 0 ? num(d.counted) : null;
        return {
          ...r,
          kind: TRANSFER.has(r.tender) ? "Transfer to ledger" : "Collected",
          counted,
          variance: counted == null ? null : round2(counted - cashPosted),
        };
      }),
    );
    const notes = [
      ...(d && d.open > 0 ? [`${d.open} drawer shift(s) are still open, so cash counted is not final.`] : []),
      ...(d && d.closed === 0 ? ["No drawer shift was closed for this date, so cashier counted is blank."] : []),
      "Cash counted is the drawer total for the date, shown on cash rows. It is not split between front office and POS.",
    ];
    return {
      rows,
      kpis: [
        {
          key: "collected",
          label: "Collected",
          type: "money",
          value: sumBy(rows.filter((r) => r.kind === "Collected"), "amount"),
        },
        { key: "cash", label: "Cash posted", type: "money", value: round2(cashPosted) },
        { key: "counted", label: "Cash counted", type: "money", value: d && d.closed > 0 ? num(d.counted) : 0 },
        {
          key: "variance",
          label: "Cash variance",
          type: "money",
          value: d && d.closed > 0 ? round2(num(d.counted) - cashPosted) : 0,
        },
      ],
      chart: null,
      notes,
    };
  },
});

// ---------------------------------------------------------------------------
const zCols: ReportColumn[] = [
  { key: "cashier", label: "Cashier", type: "text", width: 24 },
  { key: "source", label: "Source", type: "text" },
  { key: "tender", label: "Tender", type: "text" },
  { key: "count", label: "Count", type: "int", total: true },
  { key: "amount", label: "Amount", type: "money", total: true },
  { key: "shift", label: "Drawer shift", type: "text" },
  { key: "float", label: "Opening float", type: "money" },
  { key: "expected", label: "Expected cash", type: "money" },
  { key: "counted", label: "Counted", type: "money" },
  { key: "variance", label: "Variance", type: "money" },
];

defineReport({
  meta: {
    id: "cashier_z",
    title: "Cashier Z / shift",
    description:
      "Takings by cashier and tender for the business date, with each drawer shift's float, expected cash, count and variance.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: zCols,
  },
  async run({ propertyId, range }) {
    const takes = await queryParams<Record<string, unknown>>(
      `SELECT COALESCE(s.display_name, 'Not recorded') AS cashier,
              'Front office' AS source, p.method AS tender,
              COUNT(*)::int AS count, SUM(p.amount) AS amount,
              NULL::text AS shift, NULL::numeric AS float, NULL::numeric AS expected,
              NULL::numeric AS counted, NULL::numeric AS variance
       FROM v2.payments p
       LEFT JOIN v2.staff s ON s.id = p.posted_by_staff_id
       WHERE p.property_id = $1::uuid AND p.business_date = $2::date
       GROUP BY 1, p.method
       UNION ALL
       SELECT COALESCE(s.display_name, 'Not recorded'), 'POS', pp.tender,
              COUNT(*)::int, SUM(pp.amount),
              NULL, NULL, NULL, NULL, NULL
       FROM v2.pos_payments pp
       JOIN v2.pos_orders o ON o.id = pp.order_id
       LEFT JOIN v2.staff s ON s.id = pp.created_by_staff_id
       WHERE pp.property_id = $1::uuid AND o.status = 'settled'
         AND ${POS_DAY} = $2::date
       GROUP BY 1, pp.tender`,
      [propertyId, range.to],
    );
    const shifts = await queryParams<Record<string, unknown>>(
      `SELECT COALESCE(s.display_name, 'Not recorded') AS cashier,
              'Drawer' AS source, 'cash' AS tender,
              1 AS count, COALESCE(sh.counted_balance_btn, 0) AS amount,
              sh.status AS shift,
              sh.opening_float_btn AS float,
              sh.expected_balance_btn AS expected,
              sh.counted_balance_btn AS counted,
              sh.variance_btn AS variance
       FROM v2.cash_drawer_shifts sh
       LEFT JOIN v2.staff s ON s.id = COALESCE(sh.cashier_staff_id, sh.opened_by_staff_id)
       WHERE sh.property_id = $1::uuid
         AND (sh.opened_at AT TIME ZONE 'Asia/Thimphu')::date = $2::date
       ORDER BY sh.opened_at`,
      [propertyId, range.to],
    );
    const rows = shapeRows(zCols, [...takes, ...shifts]);
    const unrecorded = rows.filter((r) => r.cashier === "Not recorded" && r.source !== "Drawer").length;
    return {
      rows,
      kpis: [
        { key: "takings", label: "Takings", type: "money", value: sumBy(rows.filter((r) => r.source !== "Drawer"), "amount") },
        { key: "shifts", label: "Drawer shifts", type: "int", value: shifts.length },
        {
          key: "open",
          label: "Shifts still open",
          type: "int",
          value: shifts.filter((r) => r.shift === "open").length,
        },
      ],
      chart: null,
      notes: [
        ...(unrecorded
          ? ["Some takings have no cashier on the posting. Postings saved before 23 Dec 2026 did not record who took the money."]
          : []),
        ...(shifts.some((r) => r.shift === "open") ? ["An open drawer shift has no final count yet."] : []),
      ],
    };
  },
});

// ---------------------------------------------------------------------------
const voidCols: ReportColumn[] = [
  { key: "business_date", label: "Business date", type: "date" },
  { key: "type", label: "Type", type: "text" },
  { key: "ref", label: "Reference", type: "text", width: 28 },
  { key: "amount", label: "Amount", type: "money", total: true },
  { key: "reason", label: "Reason", type: "text", width: 28 },
  { key: "by", label: "By", type: "text" },
];

defineReport({
  meta: {
    id: "voids_reversals",
    title: "Voids, reversals and discounts",
    description: "Folio reversals and POS voids and discounts for the period, with the reason and the staff member where it was recorded.",
    category: "daily",
    tier: "daily",
    rangeKind: "range",
    compare: true,
    columns: voidCols,
    drillKey: "booking_id",
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT l.business_date::text AS business_date, 'Folio reversal' AS type,
              l.description AS ref, l.total_amount AS amount,
              NULLIF(substring(l.description from ' · ([^·]+)$'), '') AS reason,
              COALESCE(s.display_name, 'Not recorded') AS by,
              f.booking_id::text AS booking_id
       FROM v2.folio_lines l
       JOIN v2.folios f ON f.id = l.folio_id
       LEFT JOIN v2.staff s ON s.id = l.posted_by_staff_id
       WHERE l.property_id = $1::uuid
         AND l.business_date BETWEEN $2::date AND $3::date
         AND l.kind = 'adjustment'
         AND (l.description LIKE 'Reversal · %' OR l.description ILIKE '%void%')
       UNION ALL
       SELECT ${POS_DAY}::text, 'POS bill void',
              COALESCE(o.invoice_no, o.table_label, left(o.id::text, 8)),
              o.total_amount, o.void_reason, COALESCE(s.display_name, 'Not recorded'), NULL
       FROM v2.pos_orders o
       LEFT JOIN v2.staff s ON s.id = o.voided_by_staff_id
       WHERE o.property_id = $1::uuid AND o.status = 'void'
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT ${POS_DAY}::text, 'POS discount',
              COALESCE(o.invoice_no, o.table_label, left(o.id::text, 8)),
              o.discount_amount, NULL, COALESCE(s.display_name, 'Not recorded'), o.booking_id::text
       FROM v2.pos_orders o
       LEFT JOIN v2.staff s ON s.id = o.settled_by_staff_id
       WHERE o.property_id = $1::uuid AND o.status = 'settled'
         AND COALESCE(o.discount_amount, 0) > 0
         AND ${POS_DAY} BETWEEN $2::date AND $3::date
       ORDER BY 1, 2
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(voidCols, raw, ["booking_id"]);
    return {
      rows,
      kpis: [
        { key: "count", label: "Items", type: "int", value: rows.length },
        { key: "amount", label: "Amount", type: "money", value: sumBy(rows, "amount") },
      ],
      chart: null,
      notes: await backfillNote(propertyId, range.from, range.to),
    };
  },
});

// ---------------------------------------------------------------------------
const moveCols: ReportColumn[] = [
  { key: "list", label: "List", type: "text" },
  { key: "confirmation_no", label: "Booking", type: "text" },
  { key: "guest", label: "Guest", type: "text", width: 24 },
  { key: "agent", label: "Agent", type: "text", width: 20 },
  { key: "rooms", label: "Rooms", type: "text" },
  { key: "check_in", label: "Arrival", type: "date" },
  { key: "check_out", label: "Departure", type: "date" },
  { key: "status", label: "Status", type: "text" },
  { key: "balance", label: "Balance", type: "money", total: true },
  { key: "credit", label: "Credit flag", type: "text" },
];

defineReport({
  meta: {
    id: "arrivals_departures",
    title: "Arrivals, in house and departures",
    description: "Who arrives, who is in house and who departs on the business date, with folio balance and agent credit flags.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: moveCols,
    drillKey: "booking_id",
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `WITH bal AS (
         SELECT f.booking_id, SUM(l.total_amount) AS balance
         FROM v2.folio_lines l
         JOIN v2.folios f ON f.id = l.folio_id
         WHERE l.property_id = $1::uuid AND l.business_date <= $2::date
         GROUP BY f.booking_id
       ),
       agent_bal AS (
         SELECT COALESCE(f.agent_id, b.agent_id) AS agent_id, SUM(l.total_amount) AS balance
         FROM v2.folio_lines l
         JOIN v2.folios f ON f.id = l.folio_id
         LEFT JOIN v2.bookings b ON b.id = f.booking_id
         WHERE l.property_id = $1::uuid AND l.business_date <= $2::date AND f.payer_type = 'agent'
         GROUP BY 1
       ),
       rms AS (
         SELECT bl.booking_id, string_agg(DISTINCT r.number, ', ') AS rooms
         FROM v2.room_assignments ra
         JOIN v2.booking_lines bl ON bl.id = ra.booking_line_id
         JOIN v2.rooms r ON r.id = ra.room_id
         WHERE ra.property_id = $1::uuid AND ra.active AND ra.stay_date = $2::date
         GROUP BY bl.booking_id
       )
       SELECT list, confirmation_no, guest, agent, rooms, check_in, check_out, status, balance, credit, booking_id
       FROM (
         SELECT 'Arrival' AS list, b.confirmation_no, COALESCE(g.full_name, '') AS guest,
                COALESCE(a.name, '') AS agent, COALESCE(rms.rooms, '') AS rooms,
                b.check_in::text AS check_in, b.check_out::text AS check_out, b.status,
                COALESCE(bal.balance, 0) AS balance,
                CASE
                  WHEN a.credit_hold THEN 'Credit hold'
                  WHEN a.credit_limit > 0 AND COALESCE(agent_bal.balance, 0) > a.credit_limit THEN 'Over credit limit'
                  ELSE ''
                END AS credit,
                b.id::text AS booking_id
         FROM v2.bookings b
         LEFT JOIN v2.guests g ON g.id = b.guest_id
         LEFT JOIN v2.agents a ON a.id = b.agent_id
         LEFT JOIN bal ON bal.booking_id = b.id
         LEFT JOIN agent_bal ON agent_bal.agent_id = b.agent_id
         LEFT JOIN rms ON rms.booking_id = b.id
         WHERE b.property_id = $1::uuid AND b.check_in = $2::date
           AND b.status IN ('confirmed', 'held', 'checked_in', 'checked_out')
         UNION ALL
         SELECT 'In house', b.confirmation_no, COALESCE(g.full_name, ''), COALESCE(a.name, ''),
                COALESCE(rms.rooms, ''), b.check_in::text, b.check_out::text, b.status,
                COALESCE(bal.balance, 0),
                CASE
                  WHEN a.credit_hold THEN 'Credit hold'
                  WHEN a.credit_limit > 0 AND COALESCE(agent_bal.balance, 0) > a.credit_limit THEN 'Over credit limit'
                  ELSE ''
                END,
                b.id::text
         FROM v2.bookings b
         LEFT JOIN v2.guests g ON g.id = b.guest_id
         LEFT JOIN v2.agents a ON a.id = b.agent_id
         LEFT JOIN bal ON bal.booking_id = b.id
         LEFT JOIN agent_bal ON agent_bal.agent_id = b.agent_id
         LEFT JOIN rms ON rms.booking_id = b.id
         WHERE b.property_id = $1::uuid
           AND b.check_in <= $2::date AND $2::date < b.check_out
           AND b.status IN ('checked_in', 'checked_out')
         UNION ALL
         SELECT 'Departure', b.confirmation_no, COALESCE(g.full_name, ''), COALESCE(a.name, ''),
                COALESCE(rms.rooms, ''), b.check_in::text, b.check_out::text, b.status,
                COALESCE(bal.balance, 0),
                CASE
                  WHEN a.credit_hold THEN 'Credit hold'
                  WHEN a.credit_limit > 0 AND COALESCE(agent_bal.balance, 0) > a.credit_limit THEN 'Over credit limit'
                  ELSE ''
                END,
                b.id::text
         FROM v2.bookings b
         LEFT JOIN v2.guests g ON g.id = b.guest_id
         LEFT JOIN v2.agents a ON a.id = b.agent_id
         LEFT JOIN bal ON bal.booking_id = b.id
         LEFT JOIN agent_bal ON agent_bal.agent_id = b.agent_id
         LEFT JOIN rms ON rms.booking_id = b.id
         WHERE b.property_id = $1::uuid AND b.check_out = $2::date
           AND b.status IN ('checked_in', 'checked_out')
       ) x
       ORDER BY CASE list WHEN 'Arrival' THEN 1 WHEN 'In house' THEN 2 ELSE 3 END, confirmation_no
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.to],
    );
    const rows = shapeRows(moveCols, raw, ["booking_id"]);
    const flagged = rows.filter((r) => r.credit).length;
    const unsettled = rows.filter((r) => r.list === "Departure" && num(r.balance) > 0.01).length;
    return {
      rows,
      kpis: [
        { key: "arrivals", label: "Arrivals", type: "int", value: rows.filter((r) => r.list === "Arrival").length },
        { key: "in_house", label: "In house", type: "int", value: rows.filter((r) => r.list === "In house").length },
        { key: "departures", label: "Departures", type: "int", value: rows.filter((r) => r.list === "Departure").length },
        { key: "credit", label: "Credit flags", type: "int", value: flagged },
        { key: "unsettled", label: "Departures with a balance", type: "int", value: unsettled },
      ],
      chart: null,
      notes: unsettled ? [`${unsettled} departure(s) still have a folio balance.`] : [],
    };
  },
});

// ---------------------------------------------------------------------------
const nsCols: ReportColumn[] = [
  { key: "kind", label: "Type", type: "text" },
  { key: "confirmation_no", label: "Booking", type: "text" },
  { key: "guest", label: "Guest", type: "text", width: 24 },
  { key: "agent", label: "Agent", type: "text" },
  { key: "check_in", label: "Arrival", type: "date" },
  { key: "check_out", label: "Departure", type: "date" },
  { key: "charges", label: "Charges posted", type: "money", total: true },
  { key: "balance", label: "Balance", type: "money", total: true },
];

defineReport({
  meta: {
    id: "no_shows_cancellations",
    title: "No-shows and cancellations",
    description: "Bookings marked no-show or cancelled whose arrival falls in the period, with charges posted and the remaining balance.",
    category: "daily",
    tier: "daily",
    rangeKind: "range",
    compare: false,
    columns: nsCols,
    drillKey: "booking_id",
  },
  async run({ propertyId, range }) {
    const raw = await queryParams(
      `SELECT CASE b.status WHEN 'no_show' THEN 'No-show' ELSE 'Cancellation' END AS kind,
              b.confirmation_no, COALESCE(g.full_name, '') AS guest, COALESCE(a.name, '') AS agent,
              b.check_in::text AS check_in, b.check_out::text AS check_out,
              COALESCE(SUM(l.total_amount) FILTER (WHERE l.kind <> 'payment'), 0) AS charges,
              COALESCE(SUM(l.total_amount), 0) AS balance,
              b.id::text AS booking_id
       FROM v2.bookings b
       LEFT JOIN v2.guests g ON g.id = b.guest_id
       LEFT JOIN v2.agents a ON a.id = b.agent_id
       LEFT JOIN v2.folios f ON f.booking_id = b.id
       LEFT JOIN v2.folio_lines l ON l.folio_id = f.id AND l.business_date <= $3::date
       WHERE b.property_id = $1::uuid
         AND b.status IN ('no_show', 'cancelled')
         AND b.check_in BETWEEN $2::date AND $3::date
       GROUP BY b.id, b.status, b.confirmation_no, g.full_name, a.name, b.check_in, b.check_out
       ORDER BY b.check_in, b.confirmation_no
       LIMIT ${SQL_LIMIT}`,
      [propertyId, range.from, range.to],
    );
    const rows = shapeRows(nsCols, raw, ["booking_id"]);
    return {
      rows,
      kpis: [
        { key: "no_shows", label: "No-shows", type: "int", value: rows.filter((r) => r.kind === "No-show").length },
        { key: "cancellations", label: "Cancellations", type: "int", value: rows.filter((r) => r.kind === "Cancellation").length },
        { key: "charges", label: "Charges", type: "money", value: sumBy(rows, "charges") },
      ],
      chart: null,
    };
  },
});

// ---------------------------------------------------------------------------
const taxCols: ReportColumn[] = [
  { key: "source", label: "Source", type: "text" },
  { key: "department", label: "Department", type: "text", width: 28 },
  { key: "net", label: "Net", type: "money", total: true },
  { key: "sc", label: "Service charge", type: "money", total: true },
  { key: "taxable", label: "Taxable value", type: "money", total: true },
  { key: "gst", label: "GST", type: "money", total: true },
  { key: "gross", label: "Gross", type: "money", total: true },
];

defineReport({
  meta: {
    id: "tax_day_summary",
    title: "Tax summary for the day",
    description:
      "GST at 5% on net plus service charge, by department, for postings on the business date, with the invoice and receipt numbers issued and a gap check.",
    category: "daily",
    tier: "daily",
    rangeKind: "as_of",
    compare: false,
    columns: taxCols,
  },
  async run({ propertyId, range }) {
    const folio = await queryParams<{ kind: string; description: string; net: string; sc: string; gst: string; total: string }>(
      `SELECT l.kind, l.description, SUM(l.net_amount) AS net, SUM(l.sc_amount) AS sc,
              SUM(l.gst_amount) AS gst, SUM(l.total_amount) AS total
       FROM v2.folio_lines l
       WHERE l.property_id = $1::uuid AND l.business_date = $2::date
         AND l.kind NOT IN ('payment', 'deposit', 'opening_balance')
         AND NOT EXISTS (SELECT 1 FROM v2.pos_payments pp WHERE pp.folio_line_id = l.id)
       GROUP BY l.kind, l.description`,
      [propertyId, range.to],
    );
    const pos = await queryParams<{ net: string; sc: string; gst: string; total: string; n: number }>(
      `SELECT COALESCE(SUM(o.net_amount), 0) AS net, COALESCE(SUM(o.sc_amount), 0) AS sc,
              COALESCE(SUM(o.gst_amount), 0) AS gst, COALESCE(SUM(o.total_amount), 0) AS total,
              COUNT(*)::int AS n
       FROM v2.pos_orders o
       WHERE o.property_id = $1::uuid AND o.status = 'settled' AND ${POS_DAY} = $2::date`,
      [propertyId, range.to],
    );
    const acc = new Map<string, { net: number; sc: number; gst: number; gross: number }>();
    for (const r of folio) {
      const d = departmentForLine(r.kind, r.description);
      if (d === "non_revenue") continue;
      const k = DEPARTMENT_LABEL[d];
      const cur = acc.get(k) ?? { net: 0, sc: 0, gst: 0, gross: 0 };
      cur.net += num(r.net);
      cur.sc += num(r.sc);
      cur.gst += num(r.gst);
      cur.gross += num(r.total);
      acc.set(k, cur);
    }
    const rows: ReportRow[] = [...acc.entries()].map(([department, v]) => ({
      source: "Front office",
      department,
      net: round2(v.net),
      sc: round2(v.sc),
      taxable: round2(v.net + v.sc),
      gst: round2(v.gst),
      gross: round2(v.gross),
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
        gross: round2(num(p.total)),
      });
    }
    const docs = await queryParams<{ doc_no: string; kind: string; status: string }>(
      `SELECT doc_no, kind, status
       FROM v2.fiscal_docs
       WHERE property_id = $1::uuid
         AND (created_at AT TIME ZONE 'Asia/Thimphu')::date = $2::date
       ORDER BY doc_no`,
      [propertyId, range.to],
    );
    const live = docs.filter((d) => d.status !== "void");
    const gaps = serialGaps(live.map((d) => d.doc_no));
    const first = live[0]?.doc_no ?? "—";
    const last = live[live.length - 1]?.doc_no ?? "—";
    return {
      rows,
      kpis: [
        { key: "taxable", label: "Taxable value", type: "money", value: sumBy(rows, "taxable") },
        { key: "gst", label: "GST", type: "money", value: sumBy(rows, "gst") },
        { key: "docs", label: "Documents issued", type: "int", value: live.length },
        { key: "gaps", label: "Serial gaps", type: "int", value: gaps.length },
      ],
      chart: null,
      notes: [
        `Invoice and receipt range: ${first} → ${last}.`,
        ...(gaps.length ? [`Missing serials: ${gaps.join(", ")}`] : ["No serial gaps in the documents issued this day."]),
        ...(await backfillNote(propertyId, range.to, range.to)),
      ],
    };
  },
});

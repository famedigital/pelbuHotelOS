/**
 * Finance books (GoKora finance port) on live Postgres.
 *
 * Reads (desk session, property from the token):
 * - GET /v1/finance/books?from&to          P&L, balance sheet, trial balance, income heads, day book
 * - GET /v1/finance/income?mode&from&to    folio (posted, incl. not invoiced) | tax_invoice (issued only)
 * - GET /v1/finance/heads                  chart of account heads (seeded on first read)
 * - GET /v1/finance/expenses?from&to
 * - GET /v1/finance/vouchers?from&to
 *
 * Commands: finance.upsertAccountHead, finance.createExpense, finance.voidExpense,
 * finance.postVoucher, finance.voidVoucher. Money rows are append-only (void columns, no DELETE);
 * each write is one transaction with an idempotency replay check and row locks.
 */
import type { FastifyInstance } from "fastify";
import {
  DEFAULT_ACCOUNT_HEADS,
  buildFolioIncomeRows,
  buildHotelBooks,
  buildTaxInvoiceIncomeRows,
  folioKindHead,
  INCOME_HEAD_LABEL,
  normalizeHeadName,
  permission,
  roundNu,
  summarizeIncome,
  validateVoucherLines,
  type AccountGroup,
  type BooksInput,
  type IncomeHead,
} from "@hos-v2/domain";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { z } from "zod";
import { assertPermission, assertProperty, idempotencyKeySchema } from "../platform/command.js";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { registerCommand } from "./registry.js";

class FinanceError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const LOCAL_DAY = (col: string) => `(${col} AT TIME ZONE 'Asia/Thimphu')::date`;
const NON_REVENUE = ["payment", "deposit", "opening_balance", "refund", "transfer"];
const NON_CASH_METHODS = ["agent_credit", "city_ledger", "room_charge", "agent", "transfer"];

const n = (v: unknown) => Number(v) || 0;

type DeskSession = NonNullable<ReturnType<typeof verifyDeskToken>>;
type Reply = { code: (c: number) => { send: (b: unknown) => unknown } };

function financeSession(req: { headers: { authorization?: string } }, reply: Reply): DeskSession | null {
  const token = bearerToken(req.headers.authorization);
  const session = token ? verifyDeskToken(token) : null;
  if (!session) {
    reply.code(401).send({ ok: false, error: "Sign in required" });
    return null;
  }
  if (session.role === "hotel_desk") {
    reply.code(403).send({ ok: false, error: "Staff PIN unlock required for finance" });
    return null;
  }
  return session;
}

function rangeQuery(raw: unknown) {
  const q = z.object({ from: ymd, to: ymd }).safeParse(raw);
  if (!q.success || q.data.from > q.data.to) return null;
  return q.data;
}

/* ------------------------------------------------------------------ heads */

export type AccountHeadRow = {
  id: string;
  department: string;
  name: string;
  accountGroup: AccountGroup;
  gstHintPct: number;
  sortOrder: number;
  active: boolean;
};

async function seedHeads(run: TxQueryFn, propertyId: string): Promise<void> {
  const existing = await run<{ c: string }>(
    `SELECT count(*)::text AS c FROM v2.finance_account_heads WHERE property_id = $1::uuid`,
    [propertyId],
  );
  if (n(existing[0]?.c) > 0) return;
  for (const h of DEFAULT_ACCOUNT_HEADS) {
    await run(
      `INSERT INTO v2.finance_account_heads (property_id, department, name, account_group, gst_hint_pct, sort_order)
       VALUES ($1::uuid, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING`,
      [propertyId, h.department, h.name, h.accountGroup, h.gstHintPct, h.sortOrder],
    );
  }
}

async function listHeads(propertyId: string): Promise<AccountHeadRow[]> {
  await withSqlTransaction((tx) => seedHeads(tx, propertyId));
  const rows = await queryParams<{
    id: string;
    department: string;
    name: string;
    account_group: AccountGroup;
    gst_hint_pct: string;
    sort_order: number;
    active: boolean;
  }>(
    `SELECT id::text, department, name, account_group, gst_hint_pct::text, sort_order, active
       FROM v2.finance_account_heads WHERE property_id = $1::uuid
      ORDER BY department, sort_order, name`,
    [propertyId],
  );
  return rows.map((r) => ({
    id: r.id,
    department: r.department,
    name: r.name,
    accountGroup: r.account_group,
    gstHintPct: n(r.gst_hint_pct),
    sortOrder: r.sort_order,
    active: r.active,
  }));
}

/* ------------------------------------------------------------------ books */

export type DayBookRow = {
  id: string;
  date: string;
  type: "folio_payment" | "pos_sale" | "purchase" | "expense" | "voucher" | "gst_remit";
  ref: string;
  particulars: string;
  mode: string;
  inflow: number;
  outflow: number;
};

export async function loadBooksInput(
  run: TxQueryFn,
  propertyId: string,
  from: string,
  to: string,
): Promise<BooksInput> {
  const p = [propertyId, from, to];
  const [folio, pos, bills, expenses, wages, utils, vouchers, bank, cashFlow, recv, pay, stock, remit] =
    await Promise.all([
      run<{ kind: string; net: string; sc: string; gst: string }>(
        `SELECT kind, sum(net_amount)::text AS net, sum(sc_amount)::text AS sc, sum(gst_amount)::text AS gst
           FROM v2.folio_lines
          WHERE property_id = $1::uuid AND ${LOCAL_DAY("created_at")} BETWEEN $2::date AND $3::date
            AND kind <> ALL($4::text[])
          GROUP BY kind`,
        [...p, NON_REVENUE],
      ),
      run<{ net: string; sc: string; gst: string }>(
        `WITH o AS (
           SELECT po.net_amount, po.sc_amount, po.gst_amount, po.total_amount,
                  COALESCE((SELECT sum(pp.amount) FROM v2.pos_payments pp
                             WHERE pp.order_id = po.id AND pp.property_id = po.property_id
                               AND pp.tender = 'room_charge'), 0) AS room_paid
             FROM v2.pos_orders po
            WHERE po.property_id = $1::uuid AND po.status = 'settled'
              AND COALESCE(po.business_date, ${LOCAL_DAY("po.settled_at")}) BETWEEN $2::date AND $3::date)
         SELECT COALESCE(sum(net_amount * w), 0)::text AS net, COALESCE(sum(sc_amount * w), 0)::text AS sc,
                COALESCE(sum(gst_amount * w), 0)::text AS gst
           FROM (SELECT o.*, CASE WHEN total_amount > 0 THEN GREATEST(0, 1 - room_paid / total_amount) ELSE 1 END AS w
                   FROM o) x`,
        p,
      ),
      run<{ department: string; head: string; grp: AccountGroup; amount: string; gst: string }>(
        `SELECT COALESCE(h.department, pb.department, 'General') AS department,
                COALESCE(h.name, pb.category, 'Purchase') AS head,
                COALESCE(h.account_group, 'direct_expense') AS grp,
                sum(pb.grand_total_btn)::text AS amount, sum(pb.gst_btn)::text AS gst
           FROM v2.procurement_bills pb
           LEFT JOIN v2.finance_account_heads h ON h.id = pb.head_id AND h.property_id = pb.property_id
          WHERE pb.property_id = $1::uuid AND pb.status <> 'void' AND pb.voided_at IS NULL
            AND pb.bill_date BETWEEN $2::date AND $3::date
          GROUP BY 1, 2, 3`,
        p,
      ),
      run<{ department: string; head: string; grp: AccountGroup; amount: string }>(
        `SELECT h.department, h.name AS head, h.account_group AS grp, sum(e.amount_btn)::text AS amount
           FROM v2.finance_expenses e
           JOIN v2.finance_account_heads h ON h.id = e.head_id AND h.property_id = e.property_id
          WHERE e.property_id = $1::uuid AND e.voided_at IS NULL AND e.occurred_on BETWEEN $2::date AND $3::date
          GROUP BY 1, 2, 3`,
        p,
      ),
      run<{ total: string }>(
        `SELECT COALESCE(sum(net_pay_btn), 0)::text AS total FROM v2.salary_slips
          WHERE property_id = $1::uuid AND status = 'final'
            AND period_ym BETWEEN substr($2, 1, 7) AND substr($3, 1, 7)`,
        p,
      ),
      run<{ total: string }>(
        `SELECT COALESCE(sum(amount_btn), 0)::text AS total FROM v2.utility_bills
          WHERE property_id = $1::uuid AND COALESCE(status, '') <> 'void'
            AND COALESCE(billing_month, period_end) BETWEEN $2::date AND $3::date`,
        p,
      ),
      run<{ kind: "receipt" | "payment" | "contra" | "journal"; amount: string; particulars: string }>(
        `SELECT kind, amount_btn::text AS amount, particulars FROM v2.finance_vouchers
          WHERE property_id = $1::uuid AND voided_at IS NULL AND voucher_date BETWEEN $2::date AND $3::date`,
        p,
      ),
      run<{ category: string; debit: string; credit: string }>(
        `SELECT category, COALESCE(debit_btn, 0)::text AS debit, COALESCE(credit_btn, 0)::text AS credit
           FROM v2.bank_statement_lines
          WHERE property_id = $1::uuid AND txn_date BETWEEN $2::date AND $3::date AND category <> ''`,
        p,
      ),
      run<{ cash: string; bank: string }>(
        `WITH flows AS (
           SELECT CASE WHEN method = 'cash' THEN amount ELSE 0 END AS cash,
                  CASE WHEN method <> 'cash' AND method <> ALL($4::text[]) THEN amount ELSE 0 END AS bank
             FROM v2.payments
            WHERE property_id = $1::uuid AND ${LOCAL_DAY("created_at")} BETWEEN $2::date AND $3::date
           UNION ALL
           SELECT CASE WHEN pp.tender = 'cash' THEN pp.amount ELSE 0 END,
                  CASE WHEN pp.tender IN ('card', 'rma_qr') THEN pp.amount ELSE 0 END
             FROM v2.pos_payments pp
             JOIN v2.pos_orders po ON po.id = pp.order_id AND po.property_id = pp.property_id
            WHERE pp.property_id = $1::uuid AND po.status = 'settled'
              AND ${LOCAL_DAY("pp.created_at")} BETWEEN $2::date AND $3::date
           UNION ALL
           SELECT CASE WHEN payment_mode = 'cash' THEN -grand_total_btn ELSE 0 END,
                  CASE WHEN payment_mode IN ('bank', 'mbob', 'cheque') THEN -grand_total_btn ELSE 0 END
             FROM v2.procurement_bills
            WHERE property_id = $1::uuid AND status <> 'void' AND voided_at IS NULL
              AND bill_date BETWEEN $2::date AND $3::date
           UNION ALL
           SELECT CASE WHEN payment_mode = 'cash' THEN -(amount_btn - tds_btn) ELSE 0 END,
                  CASE WHEN payment_mode = 'bank' THEN -(amount_btn - tds_btn) ELSE 0 END
             FROM v2.finance_expenses
            WHERE property_id = $1::uuid AND voided_at IS NULL AND occurred_on BETWEEN $2::date AND $3::date
           UNION ALL
           SELECT CASE WHEN method = 'cash' THEN -amount ELSE 0 END,
                  CASE WHEN method <> 'cash' THEN -amount ELSE 0 END
             FROM v2.party_vouchers
            WHERE property_id = $1::uuid AND party_type = 'supplier' AND direction = 'payment'
              AND COALESCE(voucher_date, ${LOCAL_DAY("created_at")}) BETWEEN $2::date AND $3::date
           UNION ALL
           SELECT CASE WHEN lower(vl.ledger) LIKE 'cash%' THEN vl.debit_btn - vl.credit_btn ELSE 0 END,
                  CASE WHEN lower(vl.ledger) LIKE 'bank%' THEN vl.debit_btn - vl.credit_btn ELSE 0 END
             FROM v2.finance_voucher_lines vl JOIN v2.finance_vouchers v ON v.id = vl.voucher_id
            WHERE v.property_id = $1::uuid AND v.voided_at IS NULL AND v.voucher_date BETWEEN $2::date AND $3::date
         )
         SELECT COALESCE(sum(cash), 0)::text AS cash, COALESCE(sum(bank), 0)::text AS bank FROM flows`,
        [...p, NON_CASH_METHODS],
      ),
      run<{ total: string }>(
        `SELECT COALESCE(sum(bal), 0)::text AS total FROM (
           SELECT sum(fl.total_amount) AS bal FROM v2.folio_lines fl
            WHERE fl.property_id = $1::uuid GROUP BY fl.folio_id HAVING sum(fl.total_amount) > 0.005) x`,
        [propertyId],
      ),
      run<{ total: string }>(
        `SELECT (COALESCE((
            SELECT sum(pb.grand_total_btn - COALESCE(a.paid, 0)) FROM v2.procurement_bills pb
              LEFT JOIN (SELECT target_id, sum(amount) AS paid FROM v2.party_allocations
                          WHERE property_id = $1::uuid AND target_type = 'procurement_bill' GROUP BY target_id) a
                ON a.target_id = pb.id
             WHERE pb.property_id = $1::uuid AND pb.payment_mode = 'credit'
               AND pb.status <> 'void' AND pb.voided_at IS NULL), 0)
          - COALESCE((SELECT sum(on_account_amount) FROM v2.party_vouchers
                       WHERE property_id = $1::uuid AND party_type = 'supplier'), 0))::text AS total`,
        [propertyId],
      ),
      run<{ current: string; after_to: string; from_on: string }>(
        `SELECT
           COALESCE((SELECT sum(qty * unit_cost) FROM v2.stock_lots WHERE property_id = $1::uuid), 0)::text AS current,
           COALESCE((SELECT sum(m.qty_delta * COALESCE(m.unit_cost, s.cost_per_base))
                       FROM v2.stock_movements m JOIN v2.inventory_skus s ON s.id = m.sku_id
                      WHERE m.property_id = $1::uuid AND ${LOCAL_DAY("m.created_at")} > $3::date), 0)::text AS after_to,
           COALESCE((SELECT sum(m.qty_delta * COALESCE(m.unit_cost, s.cost_per_base))
                       FROM v2.stock_movements m JOIN v2.inventory_skus s ON s.id = m.sku_id
                      WHERE m.property_id = $1::uuid AND ${LOCAL_DAY("m.created_at")} >= $2::date), 0)::text AS from_on`,
        p,
      ),
      run<{ total: string }>(
        `SELECT COALESCE(sum(amount_btn), 0)::text AS total FROM v2.gst_remittances
          WHERE property_id = $1::uuid AND paid_on BETWEEN $2::date AND $3::date`,
        p,
      ),
    ]);

  const heads = new Map<IncomeHead, { net: number; sc: number; gst: number }>();
  for (const r of folio) {
    const h = folioKindHead(r.kind);
    const cur = heads.get(h) ?? { net: 0, sc: 0, gst: 0 };
    heads.set(h, { net: cur.net + n(r.net), sc: cur.sc + n(r.sc), gst: cur.gst + n(r.gst) });
  }

  const current = n(stock[0]?.current);
  return {
    from,
    to,
    folioRevenue: [...heads.entries()].map(([head, v]) => ({
      head,
      label: INCOME_HEAD_LABEL[head],
      net: roundNu(v.net),
      sc: roundNu(v.sc),
      gst: roundNu(v.gst),
    })),
    posWalkIn: { net: n(pos[0]?.net), sc: n(pos[0]?.sc), gst: n(pos[0]?.gst) },
    spend: [
      ...bills.map((b) => ({
        head: b.head,
        department: b.department,
        accountGroup: b.grp,
        amount: n(b.amount),
        inputGst: n(b.gst),
      })),
      ...expenses.map((e) => ({
        head: e.head,
        department: e.department,
        accountGroup: e.grp,
        amount: n(e.amount),
        inputGst: 0,
      })),
    ],
    wages: n(wages[0]?.total),
    utilities: n(utils[0]?.total),
    vouchers: vouchers.map((v) => ({ kind: v.kind, amount: n(v.amount), particulars: v.particulars })),
    bankLines: bank.map((b) => ({ category: b.category, debit: n(b.debit), credit: n(b.credit) })),
    cash: n(cashFlow[0]?.cash),
    bank: n(cashFlow[0]?.bank),
    receivables: n(recv[0]?.total),
    payables: Math.max(0, n(pay[0]?.total)),
    openingStock: Math.max(0, roundNu(current - n(stock[0]?.from_on))),
    closingStock: Math.max(0, roundNu(current - n(stock[0]?.after_to))),
    gstRemitted: n(remit[0]?.total),
  };
}

export async function loadDayBook(run: TxQueryFn, propertyId: string, from: string, to: string): Promise<DayBookRow[]> {
  const rows = await run<{
    id: string;
    day: string;
    type: DayBookRow["type"];
    ref: string | null;
    particulars: string | null;
    mode: string | null;
    inflow: string;
    outflow: string;
  }>(
    `SELECT * FROM (
       SELECT p.id::text AS id, ${LOCAL_DAY("p.created_at")}::text AS day, 'folio_payment' AS type,
              COALESCE(p.receipt_doc_no, b.confirmation_no) AS ref,
              COALESCE(g.full_name, 'Guest') AS particulars, p.method AS mode,
              p.amount::text AS inflow, '0' AS outflow
         FROM v2.payments p
         JOIN v2.folios f ON f.id = p.folio_id AND f.property_id = p.property_id
         LEFT JOIN v2.bookings b ON b.id = f.booking_id
         LEFT JOIN v2.guests g ON g.id = b.guest_id
        WHERE p.property_id = $1::uuid AND ${LOCAL_DAY("p.created_at")} BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT po.id::text, COALESCE(po.business_date, ${LOCAL_DAY("po.settled_at")})::text, 'pos_sale',
              COALESCE(po.invoice_no, po.table_label), 'POS ' || COALESCE(po.table_label, po.sale_path, ''),
              (SELECT string_agg(DISTINCT pp.tender, '+') FROM v2.pos_payments pp WHERE pp.order_id = po.id),
              po.total_amount::text, '0'
         FROM v2.pos_orders po
        WHERE po.property_id = $1::uuid AND po.status = 'settled'
          AND COALESCE(po.business_date, ${LOCAL_DAY("po.settled_at")}) BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT pb.id::text, pb.bill_date::text, 'purchase', pb.bill_no,
              COALESCE(pb.supplier_name, '') || COALESCE(' · ' || pb.department, ''), pb.payment_mode,
              '0', pb.grand_total_btn::text
         FROM v2.procurement_bills pb
        WHERE pb.property_id = $1::uuid AND pb.status <> 'void' AND pb.voided_at IS NULL
          AND pb.bill_date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT e.id::text, e.occurred_on::text, 'expense', e.journal_no,
              h.department || ' · ' || h.name || CASE WHEN e.payee <> '' THEN ' · ' || e.payee ELSE '' END,
              e.payment_mode, '0', e.amount_btn::text
         FROM v2.finance_expenses e JOIN v2.finance_account_heads h ON h.id = e.head_id
        WHERE e.property_id = $1::uuid AND e.voided_at IS NULL AND e.occurred_on BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT v.id::text, v.voucher_date::text, 'voucher', v.voucher_no, v.particulars, v.kind,
              (CASE WHEN v.kind = 'receipt' THEN v.amount_btn ELSE 0 END)::text,
              (CASE WHEN v.kind = 'payment' THEN v.amount_btn ELSE 0 END)::text
         FROM v2.finance_vouchers v
        WHERE v.property_id = $1::uuid AND v.voided_at IS NULL AND v.voucher_date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT r.id::text, r.paid_on::text, 'gst_remit', r.rrno, 'GST remittance ' || r.period_ym, 'bank',
              '0', r.amount_btn::text
         FROM v2.gst_remittances r
        WHERE r.property_id = $1::uuid AND r.paid_on BETWEEN $2::date AND $3::date
     ) d
     ORDER BY day, type, ref
     LIMIT 3000`,
    [propertyId, from, to],
  );
  return rows.map((r) => ({
    id: r.id,
    date: r.day,
    type: r.type,
    ref: r.ref ?? "",
    particulars: r.particulars ?? "",
    mode: r.mode ?? "",
    inflow: roundNu(n(r.inflow)),
    outflow: roundNu(n(r.outflow)),
  }));
}

/* ----------------------------------------------------------------- income */

export async function loadIncome(
  run: TxQueryFn,
  propertyId: string,
  mode: "folio" | "tax_invoice",
  from: string,
  to: string,
) {
  if (mode === "folio") {
    const lines = await run<{
      id: string;
      created_at: string;
      kind: string;
      description: string;
      net: string;
      sc: string;
      gst: string;
      total: string;
      confirmation_no: string | null;
      guest: string | null;
      payer_type: string;
      invoiced: boolean;
    }>(
      `SELECT fl.id::text, fl.created_at::text, fl.kind, fl.description,
              fl.net_amount::text AS net, fl.sc_amount::text AS sc, fl.gst_amount::text AS gst,
              fl.total_amount::text AS total, b.confirmation_no, g.full_name AS guest, f.payer_type,
              EXISTS (SELECT 1 FROM v2.fiscal_docs d
                       WHERE d.property_id = fl.property_id AND d.folio_id = fl.folio_id
                         AND d.kind = 'INV' AND d.status = 'issued' AND d.superseded_by IS NULL
                         AND d.created_at >= fl.created_at) AS invoiced
         FROM v2.folio_lines fl
         JOIN v2.folios f ON f.id = fl.folio_id AND f.property_id = fl.property_id
         LEFT JOIN v2.bookings b ON b.id = f.booking_id
         LEFT JOIN v2.guests g ON g.id = b.guest_id
        WHERE fl.property_id = $1::uuid AND ${LOCAL_DAY("fl.created_at")} BETWEEN $2::date AND $3::date
          AND fl.kind <> ALL($4::text[])
        ORDER BY fl.created_at
        LIMIT 5000`,
      [propertyId, from, to, NON_REVENUE],
    );
    const rows = buildFolioIncomeRows(
      lines.map((l) => ({
        lineId: l.id,
        postedAt: l.created_at,
        kind: l.kind,
        description: l.description,
        net: n(l.net),
        sc: n(l.sc),
        gst: n(l.gst),
        total: n(l.total),
        confirmationNo: l.confirmation_no,
        guestName: l.guest,
        roomNumber: null,
        payer: l.payer_type,
        invoiced: l.invoiced,
      })),
    );
    return { rows, summary: summarizeIncome("folio", rows) };
  }

  const [docs, posInv] = await Promise.all([
    run<{
      id: string;
      doc_no: string;
      kind: string;
      status: string;
      created_at: string;
      amount: string;
      settlement_status: string | null;
      paid: string;
      party: string | null;
      guest_name: string | null;
      stay_ref: string | null;
      superseded_by: string | null;
    }>(
      `SELECT d.id::text, d.doc_no, d.kind, d.status, d.created_at::text, COALESCE(d.amount, 0)::text AS amount,
              d.settlement_status,
              COALESCE((SELECT sum(p.amount) FROM v2.payments p
                         WHERE p.fiscal_doc_id = d.id AND p.property_id = d.property_id), 0)::text AS paid,
              d.party, d.guest_name, d.stay_ref, d.superseded_by::text
         FROM v2.fiscal_docs d
        WHERE d.property_id = $1::uuid AND d.kind IN ('INV', 'PSBN')
          AND ${LOCAL_DAY("d.created_at")} BETWEEN $2::date AND $3::date
        ORDER BY d.created_at
        LIMIT 5000`,
      [propertyId, from, to],
    ),
    run<{ id: string; invoice_no: string; day: string; total: string; label: string | null }>(
      `SELECT po.id::text, po.invoice_no, COALESCE(po.business_date, ${LOCAL_DAY("po.settled_at")})::text AS day,
              po.total_amount::text AS total, po.table_label AS label
         FROM v2.pos_orders po
        WHERE po.property_id = $1::uuid AND po.status = 'settled' AND po.invoice_no IS NOT NULL
          AND COALESCE(po.business_date, ${LOCAL_DAY("po.settled_at")}) BETWEEN $2::date AND $3::date
        ORDER BY 3
        LIMIT 5000`,
      [propertyId, from, to],
    ),
  ]);
  const rows = buildTaxInvoiceIncomeRows([
    ...docs.map((d) => ({
      docId: d.id,
      docNo: d.doc_no,
      kind: d.kind,
      status: d.status,
      issuedAt: d.created_at,
      amount: n(d.amount),
      settlementStatus: d.settlement_status,
      paidAmount: n(d.paid),
      party: d.party,
      guestName: d.guest_name,
      stayRef: d.stay_ref,
      supersededBy: d.superseded_by,
    })),
    ...posInv.map((o) => ({
      docId: o.id,
      docNo: o.invoice_no,
      kind: "PSBN",
      status: "issued",
      issuedAt: o.day,
      amount: n(o.total),
      settlementStatus: "paid",
      paidAmount: n(o.total),
      party: o.label ? `POS ${o.label}` : "POS",
      guestName: null,
      stayRef: null,
      supersededBy: null,
    })),
  ]);
  return { rows, summary: summarizeIncome("tax_invoice", rows) };
}

/* --------------------------------------------------------------- commands */

function fail(err: unknown, command: string, propertyId: string, fallback: string) {
  if (err instanceof FinanceError) return { ok: false as const, error: err.message, code: err.code };
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[finance-books] ${command} failed`, { propertyId, err: msg });
  return { ok: false as const, error: fallback, code: "PERSIST" };
}

registerCommand("finance.upsertAccountHead", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      headId: z.string().uuid().optional(),
      department: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(60),
      accountGroup: z.enum(["direct_expense", "indirect_expense", "stock"]),
      gstHintPct: z.number().min(0).max(100).default(0),
      active: z.boolean().default(true),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const name = input.name.replace(/\s+/g, " ");
  try {
    const id = await withSqlTransaction(async (tx) => {
      await seedHeads(tx, input.propertyId);
      const clash = await tx<{ id: string }>(
        `SELECT id::text FROM v2.finance_account_heads
          WHERE property_id = $1::uuid AND lower(department) = lower($2) AND lower(name) = $3`,
        [input.propertyId, input.department, normalizeHeadName(name)],
      );
      if (clash[0] && clash[0].id !== input.headId) {
        throw new FinanceError(`${input.department} already has a head called ${name}`, "CONFLICT");
      }
      if (input.headId) {
        const rows = await tx<{ id: string }>(
          `UPDATE v2.finance_account_heads
              SET department = $3, name = $4, account_group = $5, gst_hint_pct = $6, active = $7
            WHERE id = $1::uuid AND property_id = $2::uuid
            RETURNING id::text`,
          [input.headId, input.propertyId, input.department, name, input.accountGroup, input.gstHintPct, input.active],
        );
        if (!rows[0]) throw new FinanceError("Account head not found", "NOT_FOUND");
        return rows[0].id;
      }
      const rows = await tx<{ id: string }>(
        `INSERT INTO v2.finance_account_heads (property_id, department, name, account_group, gst_hint_pct, sort_order)
         VALUES ($1::uuid, $2, $3, $4, $5,
                 COALESCE((SELECT max(sort_order) + 10 FROM v2.finance_account_heads
                            WHERE property_id = $1::uuid AND lower(department) = lower($2)), 10))
         RETURNING id::text`,
        [input.propertyId, input.department, name, input.accountGroup, input.gstHintPct],
      );
      return rows[0]!.id;
    });
    ctx.audit({ action: "finance.upsertAccountHead", entityType: "finance_account_head", entityId: id, after: input });
    return { ok: true, data: { id } };
  } catch (err) {
    return fail(err, "finance.upsertAccountHead", input.propertyId, "HEAD_SAVE_FAILED");
  }
});

registerCommand("finance.createExpense", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      occurredOn: ymd,
      headId: z.string().uuid(),
      amount: z.number().positive().max(100_000_000),
      tds: z.number().min(0).default(0),
      payee: z.string().trim().max(120).default(""),
      note: z.string().trim().max(500).default(""),
      paymentMode: z.enum(["cash", "bank"]),
      journalNo: z.string().trim().max(64).optional().nullable(),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.tds > input.amount) return { ok: false, error: "TDS cannot exceed the amount", code: "VALIDATION" };
  if (input.paymentMode === "bank" && !input.journalNo?.trim()) {
    return { ok: false, error: "Journal / cheque no. required for bank payments", code: "VALIDATION" };
  }
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const result = await withSqlTransaction(async (tx) => {
      const replay = await tx<{ id: string }>(
        `SELECT id::text FROM v2.finance_expenses WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) return { id: replay[0].id, replay: true };
      const head = await tx<{ id: string; active: boolean }>(
        `SELECT id::text, active FROM v2.finance_account_heads
          WHERE id = $1::uuid AND property_id = $2::uuid FOR SHARE`,
        [input.headId, input.propertyId],
      );
      if (!head[0]) throw new FinanceError("Account head not found for this property", "NOT_FOUND");
      if (!head[0].active) throw new FinanceError("This account head is inactive", "VALIDATION");
      const rows = await tx<{ id: string }>(
        `INSERT INTO v2.finance_expenses
           (property_id, occurred_on, head_id, amount_btn, tds_btn, payee, note, payment_mode, journal_no,
            idempotency_key, created_by)
         VALUES ($1::uuid, $2::date, $3::uuid, $4, $5, $6, $7, $8, $9, $10::uuid, $11)
         RETURNING id::text`,
        [
          input.propertyId,
          input.occurredOn,
          input.headId,
          roundNu(input.amount),
          roundNu(input.tds),
          input.payee,
          input.note,
          input.paymentMode,
          input.journalNo?.trim() || null,
          input.idempotencyKey,
          ctx.actor.staffId,
        ],
      );
      return { id: rows[0]!.id, replay: false };
    });
    if (!result.replay) {
      ctx.audit({ action: "finance.createExpense", entityType: "finance_expense", entityId: result.id, after: input });
    }
    return { ok: true, data: result };
  } catch (err) {
    return fail(err, "finance.createExpense", input.propertyId, "EXPENSE_SAVE_FAILED");
  }
});

registerCommand("finance.voidExpense", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      expenseId: z.string().uuid(),
      reason: z.string().trim().min(3).max(300),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const result = await withSqlTransaction(async (tx) => {
      const rows = await tx<{ id: string; voided_at: string | null }>(
        `SELECT id::text, voided_at::text FROM v2.finance_expenses
          WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
        [input.expenseId, input.propertyId],
      );
      if (!rows[0]) throw new FinanceError("Expense not found", "NOT_FOUND");
      if (rows[0].voided_at) return { id: rows[0].id, replay: true };
      await tx(
        `UPDATE v2.finance_expenses SET voided_at = now(), void_reason = $3, voided_by = $4
          WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.expenseId, input.propertyId, input.reason, ctx.actor.staffId],
      );
      return { id: rows[0].id, replay: false };
    });
    if (!result.replay) {
      ctx.audit({ action: "finance.voidExpense", entityType: "finance_expense", entityId: result.id, after: input });
    }
    return { ok: true, data: result };
  } catch (err) {
    return fail(err, "finance.voidExpense", input.propertyId, "EXPENSE_VOID_FAILED");
  }
});

const voucherLineSchema = z.object({
  ledger: z.string().trim().min(1).max(80),
  debit: z.number().min(0).max(100_000_000),
  credit: z.number().min(0).max(100_000_000),
});

registerCommand("finance.postVoucher", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      kind: z.enum(["receipt", "payment", "contra", "journal"]),
      voucherDate: ymd,
      particulars: z.string().trim().min(2).max(300),
      lines: z.array(voucherLineSchema).min(2).max(40),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const checked = validateVoucherLines(input.lines);
  if (!checked.ok) return { ok: false, error: checked.error, code: "VALIDATION" };
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const result = await withSqlTransaction(async (tx) => {
      const replay = await tx<{ id: string; voucher_no: string }>(
        `SELECT id::text, voucher_no FROM v2.finance_vouchers
          WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) return { id: replay[0].id, voucherNo: replay[0].voucher_no, replay: true };
      const year = Number(input.voucherDate.slice(0, 4));
      const seq = await tx<{ last_value: number }>(
        `INSERT INTO v2.property_sequences (property_id, kind, year, last_value)
         VALUES ($1::uuid, 'VCH', $2, 1)
         ON CONFLICT (property_id, kind, year) DO UPDATE SET last_value = v2.property_sequences.last_value + 1
         RETURNING last_value`,
        [input.propertyId, year],
      );
      const voucherNo = `VCH-${year}-${String(n(seq[0]?.last_value)).padStart(4, "0")}`;
      const rows = await tx<{ id: string }>(
        `INSERT INTO v2.finance_vouchers
           (property_id, voucher_no, kind, voucher_date, particulars, amount_btn, idempotency_key, created_by)
         VALUES ($1::uuid, $2, $3, $4::date, $5, $6, $7::uuid, $8)
         RETURNING id::text`,
        [
          input.propertyId,
          voucherNo,
          input.kind,
          input.voucherDate,
          input.particulars,
          checked.amount,
          input.idempotencyKey,
          ctx.actor.staffId,
        ],
      );
      const id = rows[0]!.id;
      for (const l of input.lines) {
        await tx(
          `INSERT INTO v2.finance_voucher_lines (property_id, voucher_id, ledger, debit_btn, credit_btn)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5)`,
          [input.propertyId, id, l.ledger, roundNu(l.debit), roundNu(l.credit)],
        );
      }
      return { id, voucherNo, replay: false };
    });
    if (!result.replay) {
      ctx.audit({ action: "finance.postVoucher", entityType: "finance_voucher", entityId: result.id, after: input });
    }
    return { ok: true, data: result };
  } catch (err) {
    return fail(err, "finance.postVoucher", input.propertyId, "VOUCHER_SAVE_FAILED");
  }
});

registerCommand("finance.voidVoucher", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      voucherId: z.string().uuid(),
      reason: z.string().trim().min(3).max(300),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const result = await withSqlTransaction(async (tx) => {
      const rows = await tx<{ id: string; voided_at: string | null }>(
        `SELECT id::text, voided_at::text FROM v2.finance_vouchers
          WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
        [input.voucherId, input.propertyId],
      );
      if (!rows[0]) throw new FinanceError("Voucher not found", "NOT_FOUND");
      if (rows[0].voided_at) return { id: rows[0].id, replay: true };
      await tx(
        `UPDATE v2.finance_vouchers SET voided_at = now(), void_reason = $3
          WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.voucherId, input.propertyId, input.reason],
      );
      return { id: rows[0].id, replay: false };
    });
    if (!result.replay) {
      ctx.audit({ action: "finance.voidVoucher", entityType: "finance_voucher", entityId: result.id, after: input });
    }
    return { ok: true, data: result };
  } catch (err) {
    return fail(err, "finance.voidVoucher", input.propertyId, "VOUCHER_VOID_FAILED");
  }
});

/* ----------------------------------------------------------------- routes */

export async function registerFinanceBooksRoutes(app: FastifyInstance): Promise<void> {
  const guard = (req: { headers: { authorization?: string } }, reply: Reply) => {
    const gate = requireDb();
    if (!gate.ok) {
      reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
      return null;
    }
    return financeSession(req, reply);
  };

  app.get("/v1/finance/books", async (req, reply) => {
    const session = guard(req, reply);
    if (!session) return;
    const q = rangeQuery(req.query);
    if (!q) return reply.code(400).send({ ok: false, error: "from and to (YYYY-MM-DD, from ≤ to) required" });
    try {
      const [input, dayBook] = await Promise.all([
        loadBooksInput(queryParams, session.propertyId, q.from, q.to),
        loadDayBook(queryParams, session.propertyId, q.from, q.to),
      ]);
      return { ok: true as const, books: buildHotelBooks(input), dayBook, spend: input.spend };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[finance/books]");
      return reply.code(500).send({ ok: false, error: "Could not build the books" });
    }
  });

  app.get("/v1/finance/income", async (req, reply) => {
    const session = guard(req, reply);
    if (!session) return;
    const q = z.object({ mode: z.enum(["folio", "tax_invoice"]), from: ymd, to: ymd }).safeParse(req.query);
    if (!q.success || q.data.from > q.data.to) {
      return reply.code(400).send({ ok: false, error: "mode (folio|tax_invoice), from and to required" });
    }
    try {
      const data = await loadIncome(queryParams, session.propertyId, q.data.mode, q.data.from, q.data.to);
      return { ok: true as const, mode: q.data.mode, ...data };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[finance/income]");
      return reply.code(500).send({ ok: false, error: "Could not load income" });
    }
  });

  app.get("/v1/finance/heads", async (req, reply) => {
    const session = guard(req, reply);
    if (!session) return;
    try {
      return { ok: true as const, heads: await listHeads(session.propertyId) };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[finance/heads]");
      return reply.code(500).send({ ok: false, error: "Could not load account heads" });
    }
  });

  app.get("/v1/finance/expenses", async (req, reply) => {
    const session = guard(req, reply);
    if (!session) return;
    const q = rangeQuery(req.query);
    if (!q) return reply.code(400).send({ ok: false, error: "from and to required" });
    try {
      const rows = await queryParams<{
        id: string;
        occurred_on: string;
        head_id: string;
        department: string;
        head: string;
        amount: string;
        tds: string;
        payee: string;
        note: string;
        payment_mode: "cash" | "bank";
        journal_no: string | null;
        created_by: string | null;
        voided_at: string | null;
        void_reason: string | null;
      }>(
        `SELECT e.id::text, e.occurred_on::text, e.head_id::text, h.department, h.name AS head,
                e.amount_btn::text AS amount, e.tds_btn::text AS tds, e.payee, e.note, e.payment_mode,
                e.journal_no, e.created_by, e.voided_at::text, e.void_reason
           FROM v2.finance_expenses e JOIN v2.finance_account_heads h ON h.id = e.head_id
          WHERE e.property_id = $1::uuid AND e.occurred_on BETWEEN $2::date AND $3::date
          ORDER BY e.occurred_on DESC, e.created_at DESC
          LIMIT 2000`,
        [session.propertyId, q.from, q.to],
      );
      return {
        ok: true as const,
        expenses: rows.map((r) => ({
          id: r.id,
          occurredOn: r.occurred_on,
          headId: r.head_id,
          department: r.department,
          head: r.head,
          amount: n(r.amount),
          tds: n(r.tds),
          payee: r.payee,
          note: r.note,
          paymentMode: r.payment_mode,
          journalNo: r.journal_no,
          createdBy: r.created_by,
          voidedAt: r.voided_at,
          voidReason: r.void_reason,
        })),
      };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[finance/expenses]");
      return reply.code(500).send({ ok: false, error: "Could not load expenses" });
    }
  });

  app.get("/v1/finance/vouchers", async (req, reply) => {
    const session = guard(req, reply);
    if (!session) return;
    const q = rangeQuery(req.query);
    if (!q) return reply.code(400).send({ ok: false, error: "from and to required" });
    try {
      const rows = await queryParams<{
        id: string;
        voucher_no: string;
        kind: "receipt" | "payment" | "contra" | "journal";
        voucher_date: string;
        particulars: string;
        amount: string;
        voided_at: string | null;
        void_reason: string | null;
        lines: { ledger: string; debit: number | string; credit: number | string }[] | null;
      }>(
        `SELECT v.id::text, v.voucher_no, v.kind, v.voucher_date::text, v.particulars,
                v.amount_btn::text AS amount, v.voided_at::text, v.void_reason,
                (SELECT json_agg(json_build_object('ledger', l.ledger, 'debit', l.debit_btn, 'credit', l.credit_btn)
                                 ORDER BY l.debit_btn DESC)
                   FROM v2.finance_voucher_lines l WHERE l.voucher_id = v.id) AS lines
           FROM v2.finance_vouchers v
          WHERE v.property_id = $1::uuid AND v.voucher_date BETWEEN $2::date AND $3::date
          ORDER BY v.voucher_date DESC, v.voucher_no DESC
          LIMIT 2000`,
        [session.propertyId, q.from, q.to],
      );
      return {
        ok: true as const,
        vouchers: rows.map((r) => ({
          id: r.id,
          voucherNo: r.voucher_no,
          kind: r.kind,
          voucherDate: r.voucher_date,
          particulars: r.particulars,
          amount: n(r.amount),
          voidedAt: r.voided_at,
          voidReason: r.void_reason,
          lines: (r.lines ?? []).map((l) => ({ ledger: l.ledger, debit: n(l.debit), credit: n(l.credit) })),
        })),
      };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[finance/vouchers]");
      return reply.code(500).send({ ok: false, error: "Could not load vouchers" });
    }
  });
}

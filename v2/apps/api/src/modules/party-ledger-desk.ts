/**
 * Bills Receivable / Payable desk reads (GoKora bills desk parity).
 *
 * - GET /v1/party-ledger/parties?side=receivable|payable&asOf=YYYY-MM-DD
 *     party list with pending, 0-30/31-60/61-90/90+ buckets, not-due, on-account.
 * - GET /v1/party-ledger/ledger?side=…&partyId=…&from=&to=
 *     opening / voucher rows / closing + bill-wise paid status.
 *
 * Receivable = travel agents' agency folios (bill date = tax invoice date, else
 * check-out). Payable = credit procurement bills per supplier.
 */
import type { FastifyInstance } from "fastify";
import {
  addPartyAging,
  agePartyBills,
  buildPartyLedger,
  emptyPartyAging,
  summarizeBillStatus,
  billPayStatus,
  type PartyAging,
  type PartyLedgerEntry,
} from "@hos-v2/domain";
import { queryParams, requireDb } from "@hos-v2/db";
import { z } from "zod";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sideSchema = z.enum(["receivable", "payable"]);

export type DeskBill = {
  targetId: string;
  refNo: string;
  label: string;
  billDate: string;
  amount: number;
  pending: number;
  status: "unpaid" | "partial" | "paid";
};

type AgentFolioRow = {
  folio_id: string;
  agent_id: string | null;
  confirmation_no: string;
  guest: string | null;
  check_in: string;
  check_out: string;
  inv_no: string | null;
  inv_date: string | null;
  charges: string;
  balance: string;
};

async function agentFolios(propertyId: string, agentId: string | null): Promise<AgentFolioRow[]> {
  return queryParams<AgentFolioRow>(
    `SELECT f.id::text AS folio_id, COALESCE(f.agent_id, b.agent_id)::text AS agent_id,
            b.confirmation_no, g.full_name AS guest, b.check_in::text, b.check_out::text,
            inv.doc_no AS inv_no, inv.created_at::date::text AS inv_date,
            COALESCE(SUM(fl.total_amount) FILTER (WHERE fl.kind <> 'payment' AND fl.total_amount > 0), 0)::text AS charges,
            COALESCE(SUM(fl.total_amount), 0)::text AS balance
       FROM v2.folios f
       JOIN v2.bookings b ON b.id = f.booking_id AND b.property_id = f.property_id
       LEFT JOIN v2.guests g ON g.id = b.guest_id
       LEFT JOIN LATERAL (
         SELECT d.doc_no, d.created_at FROM v2.fiscal_docs d
          WHERE d.property_id = f.property_id AND d.folio_id = f.id AND d.kind = 'INV' AND d.status = 'issued'
          ORDER BY d.created_at DESC LIMIT 1
       ) inv ON true
       LEFT JOIN v2.folio_lines fl ON fl.folio_id = f.id AND fl.property_id = f.property_id
      WHERE f.property_id = $1::uuid
        AND f.payer_type = 'agent'
        AND ($2::uuid IS NULL OR COALESCE(f.agent_id, b.agent_id) = $2::uuid)
      GROUP BY f.id, COALESCE(f.agent_id, b.agent_id), b.confirmation_no, g.full_name, b.check_in, b.check_out,
               inv.doc_no, inv.created_at`,
    [propertyId, agentId],
  );
}

function agentBill(r: AgentFolioRow): DeskBill {
  const amount = round2(Number(r.charges));
  const pending = round2(Number(r.balance));
  return {
    targetId: r.folio_id,
    refNo: r.inv_no ?? r.confirmation_no,
    label: [r.guest, `${r.check_in} → ${r.check_out}`].filter(Boolean).join(" · "),
    billDate: r.inv_date ?? r.check_out,
    amount,
    pending,
    status: billPayStatus(amount, pending),
  };
}

type SupplierBillRow = {
  id: string;
  supplier_id: string | null;
  bill_no: string;
  category: string;
  bill_date: string;
  total: string;
  paid: string;
};

async function supplierBills(propertyId: string, supplierId: string | null): Promise<SupplierBillRow[]> {
  return queryParams<SupplierBillRow>(
    `SELECT pb.id::text, pb.supplier_id::text, pb.bill_no, pb.category, pb.bill_date::text,
            pb.grand_total_btn::text AS total, COALESCE(a.paid, 0)::text AS paid
       FROM v2.procurement_bills pb
       LEFT JOIN (
         SELECT target_id, SUM(amount) AS paid FROM v2.party_allocations
          WHERE property_id = $1::uuid AND target_type = 'procurement_bill'
          GROUP BY target_id
       ) a ON a.target_id = pb.id
      WHERE pb.property_id = $1::uuid
        AND pb.payment_mode = 'credit'
        AND pb.status <> 'void'
        AND pb.supplier_id IS NOT NULL
        AND ($2::uuid IS NULL OR pb.supplier_id = $2::uuid)
      ORDER BY pb.bill_date, pb.bill_no`,
    [propertyId, supplierId],
  );
}

function supplierBill(r: SupplierBillRow): DeskBill {
  const amount = round2(Number(r.total));
  const pending = round2(amount - Number(r.paid));
  return {
    targetId: r.id,
    refNo: r.bill_no,
    label: r.category,
    billDate: r.bill_date,
    amount,
    pending,
    status: billPayStatus(amount, pending),
  };
}

async function onAccountByParty(propertyId: string, partyType: "agent" | "supplier"): Promise<Map<string, number>> {
  const rows = await queryParams<{ party_id: string; n: string }>(
    `SELECT party_id::text, SUM(on_account_amount)::text AS n FROM v2.party_vouchers
      WHERE property_id = $1::uuid AND party_type = $2 GROUP BY party_id`,
    [propertyId, partyType],
  );
  return new Map(rows.map((r) => [r.party_id, round2(Number(r.n))]));
}

export type DeskPartyRow = {
  partyId: string;
  name: string;
  phone: string | null;
  aging: PartyAging;
  onAccount: number;
  billCount: number;
};

async function receivableParties(propertyId: string, asOf: string) {
  const [folios, agents, onAccount] = await Promise.all([
    agentFolios(propertyId, null),
    queryParams<{ id: string; name: string }>(
      `SELECT id::text, name FROM v2.agents WHERE property_id = $1::uuid`,
      [propertyId],
    ),
    onAccountByParty(propertyId, "agent"),
  ]);
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const byAgent = new Map<string, DeskBill[]>();
  let unassignedCount = 0;
  let unassignedPending = 0;
  for (const f of folios) {
    const bill = agentBill(f);
    if (!f.agent_id) {
      if (bill.pending > 0.005) {
        unassignedCount += 1;
        unassignedPending = round2(unassignedPending + bill.pending);
      }
      continue;
    }
    const list = byAgent.get(f.agent_id) ?? [];
    list.push(bill);
    byAgent.set(f.agent_id, list);
  }
  const ids = new Set([...byAgent.keys(), ...onAccount.keys()]);
  const rows: DeskPartyRow[] = [];
  for (const id of ids) {
    const bills = byAgent.get(id) ?? [];
    const aging = agePartyBills(bills, asOf);
    const oa = onAccount.get(id) ?? 0;
    if (!(aging.pending > 0.005) && !(oa > 0.005)) continue;
    rows.push({ partyId: id, name: names.get(id) ?? "Unknown agent", phone: null, aging, onAccount: oa, billCount: bills.length });
  }
  return { rows, unassigned: { count: unassignedCount, pending: unassignedPending } };
}

async function payableParties(propertyId: string, asOf: string) {
  const [bills, suppliers, onAccount] = await Promise.all([
    supplierBills(propertyId, null),
    queryParams<{ id: string; name: string; phone: string | null }>(
      `SELECT id::text, name, phone FROM v2.suppliers WHERE property_id = $1::uuid`,
      [propertyId],
    ),
    onAccountByParty(propertyId, "supplier"),
  ]);
  const bySupplier = new Map<string, DeskBill[]>();
  for (const b of bills) {
    if (!b.supplier_id) continue;
    const list = bySupplier.get(b.supplier_id) ?? [];
    list.push(supplierBill(b));
    bySupplier.set(b.supplier_id, list);
  }
  const rows: DeskPartyRow[] = [];
  for (const s of suppliers) {
    const list = bySupplier.get(s.id) ?? [];
    const aging = agePartyBills(list, asOf);
    const oa = onAccount.get(s.id) ?? 0;
    if (!(aging.pending > 0.005) && !(oa > 0.005)) continue;
    rows.push({ partyId: s.id, name: s.name, phone: s.phone, aging, onAccount: oa, billCount: list.length });
  }
  return { rows, unassigned: { count: 0, pending: 0 } };
}

async function receivableLedgerEntries(propertyId: string, agentId: string) {
  const folios = await agentFolios(propertyId, agentId);
  const bills = folios.map(agentBill);
  const refByFolio = new Map(bills.map((b) => [b.targetId, b.refNo]));
  const folioIds = folios.map((f) => f.folio_id);
  const entries: PartyLedgerEntry[] = bills.map((b) => ({
    id: `bill:${b.targetId}`,
    date: b.billDate,
    effect: "increase",
    amount: b.amount,
    voucherType: "Sales",
    vchNo: b.refNo,
    label: b.label,
    targetId: b.targetId,
  }));
  const voucherCovered = new Set<string>();
  if (folioIds.length > 0) {
    const covered = await queryParams<{ id: string }>(
      `SELECT sl.payment_id::text AS id
         FROM v2.ta_bulk_settlement_lines sl
         JOIN v2.party_vouchers v ON v.settlement_id = sl.settlement_id AND v.property_id = sl.property_id
        WHERE sl.property_id = $1::uuid AND v.party_type = 'agent' AND v.party_id = $2::uuid
          AND sl.payment_id IS NOT NULL
       UNION
       SELECT sl.tds_payment_id::text AS id
         FROM v2.ta_bulk_settlement_lines sl
         JOIN v2.party_vouchers v ON v.settlement_id = sl.settlement_id AND v.property_id = sl.property_id
        WHERE sl.property_id = $1::uuid AND v.party_type = 'agent' AND v.party_id = $2::uuid
          AND sl.tds_payment_id IS NOT NULL`,
      [propertyId, agentId],
    );
    for (const row of covered) voucherCovered.add(row.id);
    const lines = await queryParams<{
      id: string;
      folio_id: string;
      kind: string;
      description: string;
      total: string;
      created_at: string;
      day: string;
    }>(
      `SELECT id::text, folio_id::text, kind, description, total_amount::text AS total,
              created_at::text, (created_at AT TIME ZONE 'Asia/Thimphu')::date::text AS day
         FROM v2.folio_lines
        WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])
          AND (kind = 'payment' OR total_amount < 0)
        ORDER BY created_at, id`,
      [propertyId, folioIds],
    );
    const receipts = new Map<string, PartyLedgerEntry>();
    for (const l of lines) {
      if (voucherCovered.has(l.id)) continue;
      const total = round2(Number(l.total));
      const refNo = refByFolio.get(l.folio_id) ?? "—";
      if (l.kind !== "payment") {
        entries.push({
          id: `adj:${l.id}`,
          date: l.day,
          effect: "decrease",
          amount: Math.abs(total),
          voucherType: "Credit note",
          vchNo: refNo,
          label: l.description,
          targetId: l.folio_id,
        });
        continue;
      }
      if (total > 0) {
        entries.push({
          id: `refund:${l.id}`,
          date: l.day,
          effect: "increase",
          amount: total,
          voucherType: "Refund",
          vchNo: refNo,
          label: l.description,
          targetId: l.folio_id,
        });
        continue;
      }
      const key = l.created_at;
      const existing = receipts.get(key);
      if (existing) {
        existing.amount = round2(existing.amount + Math.abs(total));
        const applied = existing.appliedTo!.find((a) => a.targetId === l.folio_id);
        if (applied) applied.amount = round2(applied.amount + Math.abs(total));
        else existing.appliedTo!.push({ targetId: l.folio_id, refNo, amount: Math.abs(total) });
      } else {
        receipts.set(key, {
          id: `rcpt:${l.id}`,
          date: l.day,
          effect: "decrease",
          amount: Math.abs(total),
          voucherType: "Receipt",
          vchNo: `RCPT-${l.id.slice(0, 6).toUpperCase()}`,
          label: l.description,
          appliedTo: [{ targetId: l.folio_id, refNo, amount: Math.abs(total) }],
        });
      }
    }
    entries.push(...receipts.values());
  }
  const vouchers = await queryParams<{
    id: string;
    day: string;
    allocated: string;
    on_account: string;
    method: string;
    reference_no: string | null;
    applied: { targetId: string; refNo: string; amount: number }[] | null;
  }>(
    `SELECT v.id::text, v.voucher_date::text AS day, v.allocated_amount::text AS allocated,
            v.on_account_amount::text AS on_account, v.method, v.reference_no,
            (SELECT json_agg(json_build_object(
                      'targetId', a.target_id::text,
                      'refNo', COALESCE(inv.doc_no, b.confirmation_no),
                      'amount', a.amount::float8)
                    ORDER BY b.check_out, b.confirmation_no)
               FROM v2.party_allocations a
               JOIN v2.folios f ON f.id = a.target_id AND f.property_id = a.property_id
               JOIN v2.bookings b ON b.id = f.booking_id AND b.property_id = f.property_id
               LEFT JOIN LATERAL (
                 SELECT d.doc_no FROM v2.fiscal_docs d
                  WHERE d.property_id = f.property_id AND d.folio_id = f.id AND d.kind = 'INV' AND d.status = 'issued'
                  ORDER BY d.created_at DESC LIMIT 1
               ) inv ON true
              WHERE a.voucher_id = v.id AND a.property_id = v.property_id) AS applied
       FROM v2.party_vouchers v
      WHERE v.property_id = $1::uuid AND v.party_type = 'agent' AND v.party_id = $2::uuid`,
    [propertyId, agentId],
  );
  for (const v of vouchers) {
    const allocated = round2(Number(v.allocated));
    const onAccount = round2(Number(v.on_account));
    const amount = round2(allocated + onAccount);
    if (!(amount > 0.005)) continue;
    entries.push({
      id: `vch:${v.id}`,
      date: v.day,
      effect: "decrease",
      amount,
      voucherType: allocated > 0.005 ? "Receipt" : "On account",
      vchNo: `RCPT-${v.id.slice(0, 6).toUpperCase()}`,
      label: [v.method, v.reference_no].filter(Boolean).join(" · "),
      appliedTo: v.applied ?? [],
      voucherId: v.id,
    });
  }
  return { entries, bills };
}

async function payableLedgerEntries(propertyId: string, supplierId: string) {
  const rows = await supplierBills(propertyId, supplierId);
  const bills = rows.map(supplierBill);
  const entries: PartyLedgerEntry[] = bills.map((b) => ({
    id: `bill:${b.targetId}`,
    date: b.billDate,
    effect: "increase",
    amount: b.amount,
    voucherType: "Purchase",
    vchNo: b.refNo,
    label: b.label,
    targetId: b.targetId,
  }));
  const vouchers = await queryParams<{
    id: string;
    day: string;
    amount: string;
    method: string;
    reference_no: string | null;
    applied: { targetId: string; refNo: string; amount: number }[] | null;
  }>(
    `SELECT v.id::text, v.voucher_date::text AS day, v.amount::text, v.method, v.reference_no,
            (SELECT json_agg(json_build_object('targetId', a.target_id::text, 'refNo', pb.bill_no, 'amount', a.amount::float8)
                             ORDER BY pb.bill_date, pb.bill_no)
               FROM v2.party_allocations a
               JOIN v2.procurement_bills pb ON pb.id = a.target_id
              WHERE a.voucher_id = v.id) AS applied
       FROM v2.party_vouchers v
      WHERE v.property_id = $1::uuid AND v.party_type = 'supplier' AND v.party_id = $2::uuid`,
    [propertyId, supplierId],
  );
  for (const v of vouchers) {
    entries.push({
      id: `pay:${v.id}`,
      date: v.day,
      effect: "decrease",
      amount: round2(Number(v.amount)),
      voucherType: "Payment",
      vchNo: `VCH-${v.id.slice(0, 6).toUpperCase()}`,
      label: [v.method, v.reference_no].filter(Boolean).join(" · "),
      appliedTo: v.applied ?? [],
      voucherId: v.id,
    });
  }
  return { entries, bills };
}

function sessionFrom(req: { headers: { authorization?: string } }) {
  const token = bearerToken(req.headers.authorization);
  return token ? verifyDeskToken(token) : null;
}

export async function registerPartyLedgerDeskRoutes(app: FastifyInstance) {
  app.get("/v1/party-ledger/parties", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const session = sessionFrom(req);
    if (!session) return reply.code(401).send({ ok: false, error: "Sign in required" });
    const q = z.object({ side: sideSchema, asOf: ymd }).safeParse(req.query);
    if (!q.success) return reply.code(400).send({ ok: false, error: "side and asOf required" });
    try {
      const res =
        q.data.side === "receivable"
          ? await receivableParties(session.propertyId, q.data.asOf)
          : await payableParties(session.propertyId, q.data.asOf);
      const rows = res.rows.sort((a, b) => b.aging.pending - a.aging.pending || a.name.localeCompare(b.name));
      const totals = rows.reduce((t, r) => addPartyAging(t, r.aging), emptyPartyAging());
      const onAccount = round2(rows.reduce((s, r) => s + r.onAccount, 0));
      return reply.send({ ok: true, side: q.data.side, asOf: q.data.asOf, rows, totals, onAccount, unassigned: res.unassigned });
    } catch (err) {
      req.log.error({ err, side: q.data.side }, "[party-ledger] parties failed");
      return reply.code(500).send({ ok: false, error: "PARTIES_FAILED" });
    }
  });

  app.get("/v1/party-ledger/ledger", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const session = sessionFrom(req);
    if (!session) return reply.code(401).send({ ok: false, error: "Sign in required" });
    const q = z
      .object({
        side: sideSchema,
        partyId: z.string().uuid(),
        from: ymd.optional(),
        to: ymd.optional(),
      })
      .safeParse(req.query);
    if (!q.success) return reply.code(400).send({ ok: false, error: "side and partyId required" });
    const { side, partyId, from, to } = q.data;
    try {
      const party = await queryParams<{ name: string; phone: string | null }>(
        side === "receivable"
          ? `SELECT name, NULL::text AS phone FROM v2.agents WHERE id = $1::uuid AND property_id = $2::uuid`
          : `SELECT name, phone FROM v2.suppliers WHERE id = $1::uuid AND property_id = $2::uuid`,
        [partyId, session.propertyId],
      );
      if (!party[0]) return reply.code(404).send({ ok: false, error: "Party not found for this property" });
      const { entries, bills } =
        side === "receivable"
          ? await receivableLedgerEntries(session.propertyId, partyId)
          : await payableLedgerEntries(session.propertyId, partyId);
      const ledger = buildPartyLedger({ side, entries, from: from ?? null, to: to ?? null });
      const sortedBills = [...bills].sort((a, b) => a.billDate.localeCompare(b.billDate) || a.refNo.localeCompare(b.refNo));
      return reply.send({
        ok: true,
        party: { id: partyId, name: party[0].name, phone: party[0].phone },
        ...ledger,
        bills: sortedBills,
        billSummary: summarizeBillStatus(sortedBills),
        outstanding: round2(sortedBills.reduce((s, b) => s + Math.max(0, b.pending), 0)),
      });
    } catch (err) {
      req.log.error({ err, side, partyId }, "[party-ledger] ledger failed");
      return reply.code(500).send({ ok: false, error: "LEDGER_FAILED" });
    }
  });

  app.get("/v1/party-ledger/voucher", async (req, reply) => {
    if (!requireDb().ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const session = sessionFrom(req);
    if (!session) return reply.code(401).send({ ok: false, error: "Sign in required" });
    const q = z.object({ voucherId: z.string().uuid() }).safeParse(req.query);
    if (!q.success) return reply.code(400).send({ ok: false, error: "voucherId required" });
    try {
      const rows = await queryParams<{
        id: string;
        party_type: "agent" | "supplier";
        party_id: string;
        amount: string;
        tds_amount: string;
        allocated_amount: string;
        on_account_amount: string;
        method: string;
        reference_no: string | null;
        voucher_date: string;
        notes: string | null;
      }>(
        `SELECT id::text, party_type, party_id::text, amount::text, tds_amount::text,
                allocated_amount::text, on_account_amount::text, method, reference_no,
                voucher_date::text, notes
           FROM v2.party_vouchers
          WHERE id = $1::uuid AND property_id = $2::uuid`,
        [q.data.voucherId, session.propertyId],
      );
      const voucher = rows[0];
      if (!voucher) return reply.code(404).send({ ok: false, error: "Voucher not found for this property" });
      const party = await queryParams<{ name: string; phone: string | null }>(
        voucher.party_type === "agent"
          ? `SELECT name, NULL::text AS phone FROM v2.agents WHERE id = $1::uuid AND property_id = $2::uuid`
          : `SELECT name, phone FROM v2.suppliers WHERE id = $1::uuid AND property_id = $2::uuid`,
        [voucher.party_id, session.propertyId],
      );
      if (!party[0]) return reply.code(404).send({ ok: false, error: "Party not found for this property" });
      const applied =
        voucher.party_type === "agent"
          ? await queryParams<{ targetId: string; refNo: string; amount: number }>(
              `SELECT a.target_id::text AS "targetId",
                      COALESCE(inv.doc_no, b.confirmation_no) AS "refNo",
                      a.amount::float8 AS amount
                 FROM v2.party_allocations a
                 JOIN v2.folios f ON f.id = a.target_id AND f.property_id = a.property_id
                 JOIN v2.bookings b ON b.id = f.booking_id AND b.property_id = f.property_id
                 LEFT JOIN LATERAL (
                   SELECT d.doc_no FROM v2.fiscal_docs d
                    WHERE d.property_id = f.property_id AND d.folio_id = f.id AND d.kind = 'INV' AND d.status = 'issued'
                    ORDER BY d.created_at DESC LIMIT 1
                 ) inv ON true
                WHERE a.voucher_id = $1::uuid AND a.property_id = $2::uuid
                ORDER BY b.check_out, b.confirmation_no`,
              [voucher.id, session.propertyId],
            )
          : await queryParams<{ targetId: string; refNo: string; amount: number }>(
              `SELECT a.target_id::text AS "targetId", pb.bill_no AS "refNo", a.amount::float8 AS amount
                 FROM v2.party_allocations a
                 JOIN v2.procurement_bills pb ON pb.id = a.target_id AND pb.property_id = a.property_id
                WHERE a.voucher_id = $1::uuid AND a.property_id = $2::uuid
                ORDER BY pb.bill_date, pb.bill_no`,
              [voucher.id, session.propertyId],
            );
      const side = voucher.party_type === "agent" ? "receivable" : "payable";
      return reply.send({
        ok: true,
        voucher: {
          voucherId: voucher.id,
          side,
          voucherNo: `${side === "receivable" ? "RCPT" : "VCH"}-${voucher.id.slice(0, 6).toUpperCase()}`,
          date: voucher.voucher_date,
          partyName: party[0].name,
          partyPhone: party[0].phone,
          paid: round2(Number(voucher.amount)),
          tds: round2(Number(voucher.tds_amount)),
          allocated: round2(Number(voucher.allocated_amount)),
          onAccount: round2(Number(voucher.on_account_amount)),
          method: voucher.method,
          reference: voucher.reference_no,
          notes: voucher.notes,
          applied: applied.map((a) => ({ refNo: a.refNo, amount: round2(Number(a.amount)) })),
        },
      });
    } catch (err) {
      req.log.error({ err, voucherId: q.data.voucherId }, "[party-ledger] voucher failed");
      return reply.code(500).send({ ok: false, error: "VOUCHER_FAILED" });
    }
  });
}

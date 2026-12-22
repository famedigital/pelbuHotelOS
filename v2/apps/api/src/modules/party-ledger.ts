/**
 * Bill-wise receivable (agents) and payable (suppliers) — GoKora bills desk port.
 *
 * - GET  /v1/party-ledger/open-items  open bills for one party (picker source)
 * - GET  /v1/party-ledger/agents      outstanding + aging + on-account per agent
 * - agents.recordPayment              receipt → allocations post folio payments
 *                                     (via the agent settlement path); leftover on account
 * - suppliers.recordBill              credit purchase bill (payable)
 * - suppliers.recordPayment           payment → allocations against bills; leftover on account
 *
 * Every mutation is one transaction: target rows locked FOR UPDATE, open balances
 * re-read under lock, idempotency on (property_id, idempotency_key).
 */
import type { FastifyInstance } from "fastify";
import { SETTLEMENT_CHANNELS, permission, validateBillAllocations } from "@hos-v2/domain";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandContext,
  type CommandResult,
} from "../platform/command.js";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { registerCommand } from "./registry.js";
import { registerPartyLedgerDeskRoutes } from "./party-ledger-desk.js";
import {
  SettlementError,
  mirrorLinesToMemory,
  settleAgentFoliosTx,
  type SettlementResult,
} from "./group-billing.js";

class LedgerError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export type OpenItem = {
  targetId: string;
  refNo: string;
  label: string;
  billDate: string;
  dueDate: string | null;
  total: number;
  pending: number;
};

export type VoucherRow = {
  id: string;
  voucherDate: string;
  amount: number;
  tdsAmount: number;
  allocated: number;
  onAccount: number;
  method: string;
  referenceNo: string | null;
};

export type VoucherResult = {
  voucherId: string;
  allocated: number;
  onAccount: number;
  settlement: SettlementResult | null;
  allocations: { targetId: string; amount: number }[];
};

async function agentOpenItems(run: TxQueryFn, propertyId: string, agentId: string): Promise<OpenItem[]> {
  const rows = await run<{
    target_id: string;
    confirmation_no: string;
    guest: string | null;
    check_in: string;
    check_out: string;
    charges: string;
    balance: string;
    first_date: string | null;
  }>(
    `SELECT f.id::text AS target_id, b.confirmation_no, g.full_name AS guest,
            b.check_in::text, b.check_out::text,
            COALESCE(SUM(fl.total_amount) FILTER (WHERE fl.total_amount > 0), 0)::text AS charges,
            COALESCE(SUM(fl.total_amount), 0)::text AS balance,
            MIN(fl.created_at)::date::text AS first_date
       FROM v2.folios f
       JOIN v2.bookings b ON b.id = f.booking_id AND b.property_id = f.property_id
       LEFT JOIN v2.guests g ON g.id = b.guest_id
       LEFT JOIN v2.folio_lines fl ON fl.folio_id = f.id AND fl.property_id = f.property_id
      WHERE f.property_id = $1::uuid
        AND f.payer_type = 'agent'
        AND f.status = 'open'
        AND COALESCE(f.agent_id, b.agent_id) = $2::uuid
      GROUP BY f.id, b.confirmation_no, g.full_name, b.check_in, b.check_out
     HAVING COALESCE(SUM(fl.total_amount), 0) > 0.005
      ORDER BY b.check_in, f.id`,
    [propertyId, agentId],
  );
  return rows.map((r) => ({
    targetId: r.target_id,
    refNo: r.confirmation_no,
    label: [r.guest, `${r.check_in} → ${r.check_out}`].filter(Boolean).join(" · "),
    billDate: r.check_out ?? r.first_date,
    dueDate: null,
    total: round2(Number(r.charges)),
    pending: round2(Number(r.balance)),
  }));
}

async function supplierOpenItems(run: TxQueryFn, propertyId: string, supplierId: string): Promise<OpenItem[]> {
  const rows = await run<{
    id: string;
    bill_no: string;
    category: string;
    bill_date: string;
    due_date: string | null;
    total: string;
    paid: string;
  }>(
    `SELECT pb.id::text, pb.bill_no, pb.category, pb.bill_date::text, pb.due_date::text,
            pb.grand_total_btn::text AS total, COALESCE(a.paid, 0)::text AS paid
       FROM v2.procurement_bills pb
       LEFT JOIN (
         SELECT target_id, SUM(amount) AS paid
           FROM v2.party_allocations
          WHERE property_id = $1::uuid AND target_type = 'procurement_bill'
          GROUP BY target_id
       ) a ON a.target_id = pb.id
      WHERE pb.property_id = $1::uuid
        AND pb.supplier_id = $2::uuid
        AND pb.payment_mode = 'credit'
        AND pb.status <> 'void'
        AND pb.grand_total_btn - COALESCE(a.paid, 0) > 0.005
      ORDER BY pb.bill_date, pb.bill_no`,
    [propertyId, supplierId],
  );
  return rows.map((r) => ({
    targetId: r.id,
    refNo: r.bill_no,
    label: r.category,
    billDate: r.bill_date,
    dueDate: r.due_date,
    total: round2(Number(r.total)),
    pending: round2(Number(r.total) - Number(r.paid)),
  }));
}

async function onAccountBalance(
  run: TxQueryFn,
  propertyId: string,
  partyType: "agent" | "supplier",
  partyId: string,
): Promise<number> {
  const rows = await run<{ n: string }>(
    `SELECT COALESCE(SUM(on_account_amount), 0)::text AS n
       FROM v2.party_vouchers
      WHERE property_id = $1::uuid AND party_type = $2 AND party_id = $3::uuid`,
    [propertyId, partyType, partyId],
  );
  return round2(Number(rows[0]?.n ?? 0));
}

async function recentVouchers(
  run: TxQueryFn,
  propertyId: string,
  partyType: "agent" | "supplier",
  partyId: string,
): Promise<VoucherRow[]> {
  const rows = await run<{
    id: string;
    voucher_date: string;
    amount: string;
    tds_amount: string;
    allocated_amount: string;
    on_account_amount: string;
    method: string;
    reference_no: string | null;
  }>(
    `SELECT id::text, voucher_date::text, amount::text, tds_amount::text, allocated_amount::text,
            on_account_amount::text, method, reference_no
       FROM v2.party_vouchers
      WHERE property_id = $1::uuid AND party_type = $2 AND party_id = $3::uuid
      ORDER BY voucher_date DESC, created_at DESC
      LIMIT 20`,
    [propertyId, partyType, partyId],
  );
  return rows.map((r) => ({
    id: r.id,
    voucherDate: r.voucher_date,
    amount: Number(r.amount),
    tdsAmount: Number(r.tds_amount),
    allocated: Number(r.allocated_amount),
    onAccount: Number(r.on_account_amount),
    method: r.method,
    referenceNo: r.reference_no,
  }));
}

async function replayVoucher(run: TxQueryFn, propertyId: string, key: string): Promise<VoucherResult | null> {
  const rows = await run<{ result: VoucherResult | null }>(
    `SELECT result FROM v2.party_vouchers WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
    [propertyId, key],
  );
  return rows[0]?.result ?? null;
}

async function insertVoucher(
  tx: TxQueryFn,
  v: {
    propertyId: string;
    partyType: "agent" | "supplier";
    partyId: string;
    direction: "receipt" | "payment";
    amount: number;
    tdsAmount: number;
    allocated: number;
    onAccount: number;
    method: string;
    referenceNo: string | null;
    voucherDate: string | null;
    notes: string | null;
    settlementId: string | null;
    idempotencyKey: string;
    actor: string;
  },
): Promise<string> {
  const rows = await tx<{ id: string }>(
    `INSERT INTO v2.party_vouchers
       (property_id, party_type, party_id, direction, amount, tds_amount, allocated_amount, on_account_amount,
        method, reference_no, voucher_date, notes, settlement_id, idempotency_key, created_by)
     VALUES ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::date, CURRENT_DATE), $12,
             $13::uuid, $14::uuid, $15)
     RETURNING id::text`,
    [
      v.propertyId,
      v.partyType,
      v.partyId,
      v.direction,
      v.amount,
      v.tdsAmount,
      v.allocated,
      v.onAccount,
      v.method,
      v.referenceNo,
      v.voucherDate,
      v.notes,
      v.settlementId,
      v.idempotencyKey,
      v.actor,
    ],
  );
  return rows[0]!.id;
}

async function finishVoucher(
  tx: TxQueryFn,
  input: {
    propertyId: string;
    voucherId: string;
    targetType: "folio" | "procurement_bill";
    lines: { targetId: string; amount: number }[];
    allocated: number;
    onAccount: number;
    settlement: SettlementResult | null;
  },
): Promise<VoucherResult> {
  for (const l of input.lines) {
    await tx(
      `INSERT INTO v2.party_allocations (property_id, voucher_id, target_type, target_id, amount)
       VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5)`,
      [input.propertyId, input.voucherId, input.targetType, l.targetId, l.amount],
    );
  }
  const result: VoucherResult = {
    voucherId: input.voucherId,
    allocated: input.allocated,
    onAccount: input.onAccount,
    settlement: input.settlement,
    allocations: input.lines,
  };
  await tx(`UPDATE v2.party_vouchers SET result = $2::jsonb WHERE id = $1::uuid`, [
    input.voucherId,
    JSON.stringify(result),
  ]);
  return result;
}

async function runVoucher(
  command: string,
  ctx: CommandContext,
  propertyId: string,
  idempotencyKey: string,
  fn: (tx: TxQueryFn) => Promise<VoucherResult>,
): Promise<CommandResult<VoucherResult>> {
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const result = await withSqlTransaction(async (tx) => {
      const replay = await replayVoucher(tx, propertyId, idempotencyKey);
      if (replay) return replay;
      return fn(tx);
    });
    if (result.settlement) mirrorLinesToMemory(result.settlement.folios.flatMap((f) => f.lines));
    ctx.audit({ action: command, entityType: "party_voucher", entityId: result.voucherId, after: result });
    for (const f of result.settlement?.folios ?? []) {
      ctx.emit({
        type: "folio.balance_changed",
        aggregateType: "folio",
        aggregateId: f.folioId,
        payload: { delta: round2(f.lines.reduce((s, l) => s + l.totalAmount, 0)), balance: f.balance },
      });
    }
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof LedgerError) return { ok: false, error: err.message, code: err.code };
    if (err instanceof SettlementError) return { ok: false, error: err.message, code: err.code };
    const msg = err instanceof Error ? err.message : String(err);
    if (/duplicate key|unique constraint/i.test(msg)) {
      const replay = await replayVoucher(queryParams, propertyId, idempotencyKey);
      if (replay) return { ok: true, data: replay };
    }
    console.error(`[party-ledger] ${command} failed`, { propertyId, err: msg });
    return { ok: false, error: "VOUCHER_PERSIST_FAILED", code: "PERSIST" };
  }
}

const allocationSchema = z.object({ targetId: z.string().uuid(), amount: z.number().positive() });

registerCommand("agents.recordPayment", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      agentId: z.string().uuid(),
      /** Cash / bank actually received. */
      amount: z.number().positive().max(100_000_000),
      tdsAmount: z.number().min(0).default(0),
      channel: z.enum(SETTLEMENT_CHANNELS),
      referenceNo: z.string().trim().max(120).optional().nullable(),
      receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
      notes: z.string().max(500).optional().nullable(),
      allocations: z.array(allocationSchema).max(80).default([]),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.channel !== "Cash" && input.channel !== "Owner" && !input.referenceNo?.trim()) {
    return { ok: false, error: "Journal / reference no. required for bank and QR receipts", code: "VALIDATION" };
  }

  return runVoucher("agents.recordPayment", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    const agents = await tx<{ id: string; name: string }>(
      `SELECT id::text, name FROM v2.agents WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
      [input.agentId, input.propertyId],
    );
    const agent = agents[0];
    if (!agent) throw new LedgerError("Agent not found for this property", "NOT_FOUND");

    const gross = round2(input.amount + input.tdsAmount);
    let lines: { targetId: string; amount: number }[] = [];
    let allocated = 0;
    if (input.allocations.length > 0) {
      const folioIds = [...new Set(input.allocations.map((a) => a.targetId))];
      await tx(
        `SELECT id FROM v2.folios WHERE property_id = $1::uuid AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
        [input.propertyId, folioIds],
      );
      const open = await agentOpenItems(tx, input.propertyId, input.agentId);
      const checked = validateBillAllocations({
        amount: gross,
        allocations: input.allocations,
        openPendingByTargetId: new Map(open.map((o) => [o.targetId, o.pending])),
      });
      if (!checked.ok) throw new LedgerError(checked.error, "VALIDATION");
      lines = checked.lines;
      allocated = checked.allocated;
    }
    if (input.tdsAmount > 0 && input.tdsAmount - allocated > 0.009) {
      throw new LedgerError("TDS withheld must be applied to the agent's bills", "VALIDATION");
    }
    const onAccount = round2(gross - allocated);

    let settlement: SettlementResult | null = null;
    if (lines.length > 0) {
      settlement = await settleAgentFoliosTx(
        tx,
        {
          propertyId: input.propertyId,
          agentId: input.agentId,
          agentName: agent.name,
          channel: input.channel,
          referenceNo: input.referenceNo ?? null,
          receivedDate: input.receivedDate ?? undefined,
          cashReceived: round2(allocated - input.tdsAmount),
          tdsAmount: round2(input.tdsAmount),
          notes: input.notes ?? null,
          allocations: lines.map((l) => ({ folioId: l.targetId, amount: l.amount })),
          idempotencyKey: input.idempotencyKey,
        },
        ctx.actor.staffId,
      );
    }
    const voucherId = await insertVoucher(tx, {
      propertyId: input.propertyId,
      partyType: "agent",
      partyId: input.agentId,
      direction: "receipt",
      amount: round2(input.amount),
      tdsAmount: round2(input.tdsAmount),
      allocated,
      onAccount,
      method: input.channel,
      referenceNo: input.referenceNo ?? null,
      voucherDate: input.receivedDate ?? null,
      notes: input.notes ?? null,
      settlementId: settlement?.settlementId ?? null,
      idempotencyKey: input.idempotencyKey,
      actor: ctx.actor.staffId,
    });
    return finishVoucher(tx, {
      propertyId: input.propertyId,
      voucherId,
      targetType: "folio",
      lines,
      allocated,
      onAccount,
      settlement,
    });
  });
});

registerCommand("suppliers.recordBill", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      supplierId: z.string().uuid(),
      billNo: z.string().trim().min(1).max(64),
      billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
      category: z.string().trim().min(1).max(80),
      taxable: z.number().min(0),
      gst: z.number().min(0),
      nonTaxable: z.number().min(0),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  const total = round2(input.taxable + input.gst + input.nonTaxable);
  if (!(total > 0)) return { ok: false, error: "Bill total must be positive", code: "VALIDATION" };
  try {
    const bill = await withSqlTransaction(async (tx) => {
      const replay = await tx<{ id: string }>(
        `SELECT id::text FROM v2.procurement_bills WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) return { id: replay[0].id, total };
      const sup = await tx<{ name: string; terms: number }>(
        `SELECT name, payment_terms_days AS terms FROM v2.suppliers
          WHERE id = $1::uuid AND property_id = $2::uuid AND active`,
        [input.supplierId, input.propertyId],
      );
      if (!sup[0]) throw new LedgerError("Supplier not found for this property", "NOT_FOUND");
      const dup = await tx<{ id: string }>(
        `SELECT id::text FROM v2.procurement_bills
          WHERE property_id = $1::uuid AND supplier_id = $2::uuid AND upper(bill_no) = upper($3) AND status <> 'void'`,
        [input.propertyId, input.supplierId, input.billNo],
      );
      if (dup[0]) throw new LedgerError(`Bill ${input.billNo} already recorded for this supplier`, "CONFLICT");
      const rows = await tx<{ id: string }>(
        `INSERT INTO v2.procurement_bills
           (property_id, supplier_id, bill_no, bill_date, due_date, supplier_name, category,
            taxable_btn, gst_btn, non_taxable_btn, grand_total_btn, payment_mode, status, idempotency_key)
         VALUES ($1::uuid, $2::uuid, $3, $4::date,
                 COALESCE($5::date, $4::date + $6::int), $7, $8, $9, $10, $11, $12, 'credit', 'posted', $13::uuid)
         RETURNING id::text`,
        [
          input.propertyId,
          input.supplierId,
          input.billNo,
          input.billDate,
          input.dueDate ?? null,
          sup[0].terms,
          sup[0].name,
          input.category,
          round2(input.taxable),
          round2(input.gst),
          round2(input.nonTaxable),
          total,
          input.idempotencyKey,
        ],
      );
      return { id: rows[0]!.id, total };
    });
    ctx.audit({ action: "suppliers.recordBill", entityType: "procurement_bill", entityId: bill.id, after: input });
    return { ok: true, data: bill };
  } catch (err) {
    if (err instanceof LedgerError) return { ok: false, error: err.message, code: err.code };
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[party-ledger] suppliers.recordBill failed", { propertyId: input.propertyId, err: msg });
    return { ok: false, error: "BILL_PERSIST_FAILED", code: "PERSIST" };
  }
});

registerCommand("suppliers.recordPayment", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      supplierId: z.string().uuid(),
      amount: z.number().positive().max(100_000_000),
      method: z.enum(["cash", "bank", "mbob", "cheque"]),
      referenceNo: z.string().trim().max(120).optional().nullable(),
      paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
      notes: z.string().max(500).optional().nullable(),
      allocations: z.array(allocationSchema).max(80).default([]),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (input.method !== "cash" && !input.referenceNo?.trim()) {
    return { ok: false, error: "Journal / cheque no. required for non-cash payments", code: "VALIDATION" };
  }

  return runVoucher("suppliers.recordPayment", ctx, input.propertyId, input.idempotencyKey, async (tx) => {
    const sup = await tx<{ id: string }>(
      `SELECT id::text FROM v2.suppliers WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
      [input.supplierId, input.propertyId],
    );
    if (!sup[0]) throw new LedgerError("Supplier not found for this property", "NOT_FOUND");
    let lines: { targetId: string; amount: number }[] = [];
    let allocated = 0;
    if (input.allocations.length > 0) {
      const billIds = [...new Set(input.allocations.map((a) => a.targetId))];
      await tx(
        `SELECT id FROM v2.procurement_bills
          WHERE property_id = $1::uuid AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
        [input.propertyId, billIds],
      );
      const open = await supplierOpenItems(tx, input.propertyId, input.supplierId);
      const checked = validateBillAllocations({
        amount: input.amount,
        allocations: input.allocations,
        openPendingByTargetId: new Map(open.map((o) => [o.targetId, o.pending])),
      });
      if (!checked.ok) throw new LedgerError(checked.error, "VALIDATION");
      lines = checked.lines;
      allocated = checked.allocated;
    }
    const onAccount = round2(input.amount - allocated);
    const voucherId = await insertVoucher(tx, {
      propertyId: input.propertyId,
      partyType: "supplier",
      partyId: input.supplierId,
      direction: "payment",
      amount: round2(input.amount),
      tdsAmount: 0,
      allocated,
      onAccount,
      method: input.method,
      referenceNo: input.referenceNo ?? null,
      voucherDate: input.paidDate ?? null,
      notes: input.notes ?? null,
      settlementId: null,
      idempotencyKey: input.idempotencyKey,
      actor: ctx.actor.staffId,
    });
    return finishVoucher(tx, {
      propertyId: input.propertyId,
      voucherId,
      targetType: "procurement_bill",
      lines,
      allocated,
      onAccount,
      settlement: null,
    });
  });
});

function sessionFrom(req: { headers: { authorization?: string } }) {
  const token = bearerToken(req.headers.authorization);
  return token ? verifyDeskToken(token) : null;
}

export async function registerPartyLedgerRoutes(app: FastifyInstance) {
  await registerPartyLedgerDeskRoutes(app);
  app.get("/v1/party-ledger/open-items", async (req, reply) => {
    const gate = requireDb();
    if (!gate.ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const session = sessionFrom(req);
    if (!session) return reply.code(401).send({ ok: false, error: "Sign in required" });
    const q = z
      .object({ partyType: z.enum(["agent", "supplier"]), partyId: z.string().uuid() })
      .safeParse(req.query);
    if (!q.success) return reply.code(400).send({ ok: false, error: "partyType and partyId required" });
    const { partyType, partyId } = q.data;
    try {
      const items =
        partyType === "agent"
          ? await agentOpenItems(queryParams, session.propertyId, partyId)
          : await supplierOpenItems(queryParams, session.propertyId, partyId);
      const [onAccount, vouchers] = await Promise.all([
        onAccountBalance(queryParams, session.propertyId, partyType, partyId),
        recentVouchers(queryParams, session.propertyId, partyType, partyId),
      ]);
      return reply.send({
        ok: true,
        items,
        outstanding: round2(items.reduce((s, i) => s + i.pending, 0)),
        onAccount,
        vouchers,
      });
    } catch (err) {
      req.log.error({ err, partyType, partyId }, "[party-ledger] open-items failed");
      return reply.code(500).send({ ok: false, error: "OPEN_ITEMS_FAILED" });
    }
  });

  app.get("/v1/party-ledger/agents", async (req, reply) => {
    const gate = requireDb();
    if (!gate.ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const session = sessionFrom(req);
    if (!session) return reply.code(401).send({ ok: false, error: "Sign in required" });
    try {
      const rows = await queryParams<{
        agent_id: string;
        current: string;
        d30: string;
        d60: string;
        d90: string;
        on_account: string;
      }>(
        `WITH open_folios AS (
           SELECT COALESCE(f.agent_id, b.agent_id) AS agent_id,
                  SUM(fl.total_amount) AS balance,
                  (SELECT current_business_date FROM v2.properties WHERE id = $1::uuid) - MIN(fl.created_at)::date AS age
             FROM v2.folios f
             JOIN v2.bookings b ON b.id = f.booking_id AND b.property_id = f.property_id
             JOIN v2.folio_lines fl ON fl.folio_id = f.id AND fl.property_id = f.property_id
            WHERE f.property_id = $1::uuid AND f.payer_type = 'agent' AND f.status = 'open'
              AND COALESCE(f.agent_id, b.agent_id) IS NOT NULL
            GROUP BY f.id, COALESCE(f.agent_id, b.agent_id)
           HAVING SUM(fl.total_amount) > 0.005
         ),
         aged AS (
           SELECT agent_id,
                  SUM(balance) FILTER (WHERE age <= 30) AS current,
                  SUM(balance) FILTER (WHERE age > 30 AND age <= 60) AS d30,
                  SUM(balance) FILTER (WHERE age > 60 AND age <= 90) AS d60,
                  SUM(balance) FILTER (WHERE age > 90) AS d90
             FROM open_folios GROUP BY agent_id
         ),
         adv AS (
           SELECT party_id AS agent_id, SUM(on_account_amount) AS on_account
             FROM v2.party_vouchers
            WHERE property_id = $1::uuid AND party_type = 'agent'
            GROUP BY party_id
         )
         SELECT COALESCE(aged.agent_id, adv.agent_id)::text AS agent_id,
                COALESCE(aged.current, 0)::text AS current, COALESCE(aged.d30, 0)::text AS d30,
                COALESCE(aged.d60, 0)::text AS d60, COALESCE(aged.d90, 0)::text AS d90,
                COALESCE(adv.on_account, 0)::text AS on_account
           FROM aged FULL OUTER JOIN adv ON adv.agent_id = aged.agent_id`,
        [session.propertyId],
      );
      return reply.send({
        ok: true,
        agents: rows.map((r) => {
          const aging = {
            current: round2(Number(r.current)),
            d30: round2(Number(r.d30)),
            d60: round2(Number(r.d60)),
            d90: round2(Number(r.d90)),
          };
          return {
            agentId: r.agent_id,
            aging,
            outstanding: round2(aging.current + aging.d30 + aging.d60 + aging.d90),
            onAccount: round2(Number(r.on_account)),
          };
        }),
      });
    } catch (err) {
      req.log.error({ err }, "[party-ledger] agents summary failed");
      return reply.code(500).send({ ok: false, error: "AGENT_LEDGER_FAILED" });
    }
  });
}

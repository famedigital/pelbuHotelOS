/**
 * Agency master bill commands:
 * - finance.getFolioTaxPolicies — policy + drift per agency folio
 * - finance.setFolioTaxPolicy — SC/GST exemption via append-only delta lines, TDS flag
 * - finance.bulkAgentSettlement — one remittance (+ TDS withheld) across many folios
 * DB path is one transaction with folio row locks; memory path serves DB-less dev.
 */
import {
  TAX_POLICY_LINE_KIND,
  TDS_PAYMENT_METHOD,
  SETTLEMENT_CHANNELS,
  paymentMethodForChannel,
  permission,
  planBulkSettlement,
  planFolioTaxPolicyAdjustment,
  taxPolicyLineDescription,
  type FolioTaxPolicy,
  type SettlementChannel,
} from "@hos-v2/domain";
import { getDb, queryParams, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandResult,
} from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { registerCommand } from "./registry.js";

class CommandError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

function isUniqueViolation(msg: string): boolean {
  return /duplicate key|unique constraint/i.test(msg);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function gstRateFor(propertyId: string): number {
  const p = store.ensureDemoProperty(propertyId);
  return p.gstEnabled ? p.gstRate : 0;
}

type PolicyRow = FolioTaxPolicy & { tdsApplies: boolean };

const memoryPolicies = new Map<string, PolicyRow>();
const memoryPolicyReplays = new Map<string, SetPolicyResult>();
const memorySettlementReplays = new Map<string, SettlementResult>();

export type LineAck = {
  id: string;
  folioId: string;
  kind: string;
  description: string;
  netAmount: number;
  scAmount: number;
  gstAmount: number;
  totalAmount: number;
  postedAt: string;
};

type SetPolicyResult = {
  policy: PolicyRow;
  folios: { folioId: string; line: LineAck | null; balance: number }[];
};

type SettlementResult = {
  settlementId: string;
  total: number;
  cashReceived: number;
  tdsAmount: number;
  folios: { folioId: string; lines: LineAck[]; balance: number }[];
};

function mirrorLinesToMemory(lines: LineAck[]): void {
  for (const l of lines) {
    if (store.folioLines.some((x) => x.id === l.id)) continue;
    store.folioLines.push({
      id: l.id,
      folioId: l.folioId,
      propertyId: store.folios.find((f) => f.id === l.folioId)?.propertyId ?? "",
      description: l.description,
      net: l.netAmount,
      scAmount: l.scAmount,
      gstAmount: l.gstAmount,
      totalAmount: l.totalAmount,
      sourceType: l.kind,
      sourceId: l.id,
      stream: "master",
    });
    const folio = store.folios.find((f) => f.id === l.folioId);
    if (folio) folio.balance = round2(folio.balance + l.totalAmount);
  }
}

function memoryFolioBalance(folioId: string): number {
  return round2(
    store.folioLines
      .filter((l) => l.folioId === folioId)
      .reduce((s, l) => s + (l.totalAmount ?? l.net), 0),
  );
}

function memoryFiscalLocked(propertyId: string, folioIds: string[]): string | null {
  const doc = store.fiscalDocs.find(
    (d) =>
      d.propertyId === propertyId &&
      d.folioId != null &&
      folioIds.includes(d.folioId) &&
      d.status === "issued" &&
      (d.kind === "INV" || d.kind === "PSBN"),
  );
  return doc?.docNo ?? null;
}

async function lockAgencyFolios(
  tx: TxQueryFn,
  propertyId: string,
  folioIds: string[],
  opts: { requireAgent: boolean },
): Promise<void> {
  const rows = await tx<{ id: string; payer_type: string; status: string }>(
    `SELECT id::text, payer_type, status
       FROM v2.folios
      WHERE property_id = $1::uuid AND id = ANY($2::uuid[])
      ORDER BY id
      FOR UPDATE`,
    [propertyId, folioIds],
  );
  if (rows.length !== folioIds.length) {
    throw new CommandError("Folio not found for this property", "NOT_FOUND");
  }
  for (const r of rows) {
    if (r.status !== "open") throw new CommandError(`Folio is ${r.status}`, "STATE");
    if (opts.requireAgent && r.payer_type !== "agent") {
      throw new CommandError("Tax policy applies to agency (master) folios only", "STATE");
    }
  }
}

const folioIdsSchema = z.array(z.string().uuid()).min(1).max(80);

registerCommand("finance.getFolioTaxPolicies", async (raw, ctx) => {
  const input = z
    .object({ propertyId: z.string().uuid(), folioIds: folioIdsSchema })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "view")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const folioIds = [...new Set(input.folioIds)];
  const gstRate = gstRateFor(input.propertyId);

  const db = getDb();
  if (db) {
    const [policies, lines, locked] = await Promise.all([
      queryParams<{ folio_id: string; sc_exempt: boolean; gst_exempt: boolean; tds_applies: boolean }>(
        `SELECT folio_id::text, sc_exempt, gst_exempt, tds_applies
           FROM v2.folio_tax_policies
          WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])`,
        [input.propertyId, folioIds],
      ),
      queryParams<{ folio_id: string; kind: string; sc_amount: string; gst_amount: string }>(
        `SELECT folio_id::text, kind, sc_amount::text, gst_amount::text
           FROM v2.folio_lines
          WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])`,
        [input.propertyId, folioIds],
      ),
      queryParams<{ doc_no: string }>(
        `SELECT doc_no FROM v2.fiscal_docs
          WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])
            AND status = 'issued' AND kind IN ('INV', 'PSBN')
          ORDER BY created_at LIMIT 1`,
        [input.propertyId, folioIds],
      ),
    ]);
    const byFolio = new Map(policies.map((p) => [p.folio_id, p]));
    return {
      ok: true,
      data: {
        lockedBy: locked[0]?.doc_no ?? null,
        folios: folioIds.map((folioId) => {
          const p = byFolio.get(folioId);
          const policy: PolicyRow = {
            scExempt: Boolean(p?.sc_exempt),
            gstExempt: Boolean(p?.gst_exempt),
            tdsApplies: Boolean(p?.tds_applies),
          };
          const plan = planFolioTaxPolicyAdjustment({
            lines: lines
              .filter((l) => l.folio_id === folioId)
              .map((l) => ({ kind: l.kind, scAmount: Number(l.sc_amount), gstAmount: Number(l.gst_amount) })),
            policy,
            gstRate,
          });
          return { folioId, policy, drift: plan.totalDelta };
        }),
      },
    };
  }

  return {
    ok: true,
    data: {
      lockedBy: memoryFiscalLocked(input.propertyId, folioIds),
      folios: folioIds.map((folioId) => {
        const policy = memoryPolicies.get(folioId) ?? {
          scExempt: false,
          gstExempt: false,
          tdsApplies: false,
        };
        const plan = planFolioTaxPolicyAdjustment({
          lines: store.folioLines
            .filter((l) => l.folioId === folioId)
            .map((l) => ({ kind: l.sourceType, scAmount: l.scAmount ?? 0, gstAmount: l.gstAmount ?? 0 })),
          policy,
          gstRate,
        });
        return { folioId, policy, drift: plan.totalDelta };
      }),
    },
  };
});

const setPolicySchema = z.object({
  propertyId: z.string().uuid(),
  folioIds: folioIdsSchema,
  scExempt: z.boolean(),
  gstExempt: z.boolean(),
  tdsApplies: z.boolean(),
  reason: z.string().trim().min(3).max(300),
  idempotencyKey: idempotencyKeySchema,
});

registerCommand("finance.setFolioTaxPolicy", async (raw, ctx): Promise<CommandResult<SetPolicyResult>> => {
  const input = setPolicySchema.parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("finance", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const folioIds = [...new Set(input.folioIds)];
  const policy: PolicyRow = {
    scExempt: input.scExempt,
    gstExempt: input.gstExempt,
    tdsApplies: input.tdsApplies,
  };
  const gstRate = gstRateFor(input.propertyId);
  const description = taxPolicyLineDescription(policy);
  const actorName = ctx.actor.staffId;

  const db = getDb();
  let result: SetPolicyResult;
  if (db) {
    try {
      result = await withSqlTransaction(async (tx) => {
        const replay = await tx<{ result: SetPolicyResult }>(
          `SELECT result FROM v2.folio_tax_policy_events
            WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
          [input.propertyId, input.idempotencyKey],
        );
        if (replay[0]) return replay[0].result;

        await lockAgencyFolios(tx, input.propertyId, folioIds, { requireAgent: true });
        /* A concurrent submit with the same key may have committed while we waited on the locks. */
        const raced = await tx<{ result: SetPolicyResult }>(
          `SELECT result FROM v2.folio_tax_policy_events
            WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
          [input.propertyId, input.idempotencyKey],
        );
        if (raced[0]) return raced[0].result;
        const locked = await tx<{ doc_no: string }>(
          `SELECT doc_no FROM v2.fiscal_docs
            WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])
              AND status = 'issued' AND kind IN ('INV', 'PSBN')
            LIMIT 1`,
          [input.propertyId, folioIds],
        );
        if (locked[0]) {
          throw new CommandError(
            `Tax invoice ${locked[0].doc_no} already issued — void/credit-note it before changing tax`,
            "FISCAL_LOCKED",
          );
        }

        const lines = await tx<{
          folio_id: string;
          kind: string;
          sc_amount: string;
          gst_amount: string;
          total_amount: string;
        }>(
          `SELECT folio_id::text, kind, sc_amount::text, gst_amount::text, total_amount::text
             FROM v2.folio_lines
            WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])`,
          [input.propertyId, folioIds],
        );

        const out: SetPolicyResult["folios"] = [];
        for (const folioId of folioIds) {
          const mine = lines.filter((l) => l.folio_id === folioId);
          let balance = round2(mine.reduce((s, l) => s + Number(l.total_amount), 0));
          const plan = planFolioTaxPolicyAdjustment({
            lines: mine.map((l) => ({
              kind: l.kind,
              scAmount: Number(l.sc_amount),
              gstAmount: Number(l.gst_amount),
            })),
            policy,
            gstRate,
          });
          let line: LineAck | null = null;
          if (plan.totalDelta !== 0) {
            const id = crypto.randomUUID();
            const ins = await tx<{ created_at: string }>(
              `INSERT INTO v2.folio_lines
                 (id, property_id, folio_id, kind, description, net_amount, sc_amount, gst_amount, total_amount, idempotency_key)
               VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, 0, $6, $7, $8, $9::uuid)
               RETURNING created_at::text`,
              [
                id,
                input.propertyId,
                folioId,
                TAX_POLICY_LINE_KIND,
                description,
                plan.scDelta,
                plan.gstDelta,
                plan.totalDelta,
                crypto.randomUUID(),
              ],
            );
            balance = round2(balance + plan.totalDelta);
            line = {
              id,
              folioId,
              kind: TAX_POLICY_LINE_KIND,
              description,
              netAmount: 0,
              scAmount: plan.scDelta,
              gstAmount: plan.gstDelta,
              totalAmount: plan.totalDelta,
              postedAt: ins[0]?.created_at ?? new Date().toISOString(),
            };
          }
          await tx(
            `INSERT INTO v2.folio_tax_policies
               (folio_id, property_id, sc_exempt, gst_exempt, tds_applies, reason, updated_by, updated_at)
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, now())
             ON CONFLICT (folio_id) DO UPDATE SET
               sc_exempt = EXCLUDED.sc_exempt,
               gst_exempt = EXCLUDED.gst_exempt,
               tds_applies = EXCLUDED.tds_applies,
               reason = EXCLUDED.reason,
               updated_by = EXCLUDED.updated_by,
               updated_at = now(),
               version = v2.folio_tax_policies.version + 1
             WHERE v2.folio_tax_policies.property_id = EXCLUDED.property_id`,
            [folioId, input.propertyId, policy.scExempt, policy.gstExempt, policy.tdsApplies, input.reason, actorName],
          );
          out.push({ folioId, line, balance });
        }
        const res: SetPolicyResult = { policy, folios: out };
        await tx(
          `INSERT INTO v2.folio_tax_policy_events
             (property_id, idempotency_key, folio_ids, sc_exempt, gst_exempt, tds_applies, reason, result, actor)
           VALUES ($1::uuid, $2::uuid, $3::uuid[], $4, $5, $6, $7, $8::jsonb, $9)`,
          [
            input.propertyId,
            input.idempotencyKey,
            folioIds,
            policy.scExempt,
            policy.gstExempt,
            policy.tdsApplies,
            input.reason,
            JSON.stringify(res),
            actorName,
          ],
        );
        return res;
      });
    } catch (err) {
      if (err instanceof CommandError) return { ok: false, error: err.message, code: err.code };
      const msg = err instanceof Error ? err.message : String(err);
      if (isUniqueViolation(msg)) {
        const replay = await queryParams<{ result: SetPolicyResult }>(
          `SELECT result FROM v2.folio_tax_policy_events
            WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
          [input.propertyId, input.idempotencyKey],
        );
        if (replay[0]) return { ok: true, data: replay[0].result };
      }
      console.error("[group-billing] setFolioTaxPolicy failed", { propertyId: input.propertyId, err: msg });
      return { ok: false, error: "TAX_POLICY_PERSIST_FAILED", code: "PERSIST" };
    }
    mirrorLinesToMemory(result.folios.flatMap((f) => (f.line ? [f.line] : [])));
  } else {
    const replay = memoryPolicyReplays.get(`${input.propertyId}:${input.idempotencyKey}`);
    if (replay) return { ok: true, data: replay };
    for (const id of folioIds) {
      const folio = store.folios.find((f) => f.id === id && f.propertyId === input.propertyId);
      if (!folio) return { ok: false, error: "Folio not found for this property", code: "NOT_FOUND" };
      if (folio.status !== "open") return { ok: false, error: `Folio is ${folio.status}`, code: "STATE" };
      if (folio.payerType !== "agent") {
        return { ok: false, error: "Tax policy applies to agency (master) folios only", code: "STATE" };
      }
    }
    const lockedBy = memoryFiscalLocked(input.propertyId, folioIds);
    if (lockedBy) {
      return {
        ok: false,
        error: `Tax invoice ${lockedBy} already issued — void/credit-note it before changing tax`,
        code: "FISCAL_LOCKED",
      };
    }
    const out: SetPolicyResult["folios"] = [];
    const posted: LineAck[] = [];
    for (const folioId of folioIds) {
      const plan = planFolioTaxPolicyAdjustment({
        lines: store.folioLines
          .filter((l) => l.folioId === folioId)
          .map((l) => ({ kind: l.sourceType, scAmount: l.scAmount ?? 0, gstAmount: l.gstAmount ?? 0 })),
        policy,
        gstRate,
      });
      let line: LineAck | null = null;
      if (plan.totalDelta !== 0) {
        line = {
          id: crypto.randomUUID(),
          folioId,
          kind: TAX_POLICY_LINE_KIND,
          description,
          netAmount: 0,
          scAmount: plan.scDelta,
          gstAmount: plan.gstDelta,
          totalAmount: plan.totalDelta,
          postedAt: new Date().toISOString(),
        };
        posted.push(line);
      }
      memoryPolicies.set(folioId, policy);
      out.push({ folioId, line, balance: 0 });
    }
    mirrorLinesToMemory(posted);
    for (const f of out) f.balance = memoryFolioBalance(f.folioId);
    result = { policy, folios: out };
    memoryPolicyReplays.set(`${input.propertyId}:${input.idempotencyKey}`, result);
  }

  ctx.audit({
    action: "finance.setFolioTaxPolicy",
    entityType: "folio",
    entityId: folioIds[0],
    reason: input.reason,
    after: result,
  });
  for (const f of result.folios) {
    if (!f.line) continue;
    ctx.emit({
      type: "folio.balance_changed",
      aggregateType: "folio",
      aggregateId: f.folioId,
      payload: { delta: f.line.totalAmount, balance: f.balance },
    });
  }
  return { ok: true, data: result };
});

const settlementSchema = z.object({
  propertyId: z.string().uuid(),
  agentId: z.string().uuid().optional().nullable(),
  agentName: z.string().trim().min(1).max(160),
  channel: z.enum(SETTLEMENT_CHANNELS),
  referenceNo: z.string().trim().max(120).optional().nullable(),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cashReceived: z.number().min(0),
  tdsAmount: z.number().min(0).default(0),
  notes: z.string().max(500).optional().nullable(),
  allocations: z
    .array(z.object({ folioId: z.string().uuid(), amount: z.number().positive() }))
    .min(1)
    .max(80),
  idempotencyKey: idempotencyKeySchema,
});

function settlementLineDescriptions(channel: SettlementChannel, ref: string | null) {
  const suffix = ref ? ` · ${ref}` : "";
  return {
    cash: `Agent settlement · ${channel}${suffix}`,
    tds: `TDS withheld by agent${suffix}`,
  };
}

registerCommand(
  "finance.bulkAgentSettlement",
  async (raw, ctx): Promise<CommandResult<SettlementResult>> => {
    const input = settlementSchema.parse(raw);
    const denied =
      assertPermission(ctx.actor, permission("finance", "write")) ??
      assertProperty(ctx.actor, input.propertyId);
    if (denied) return denied;
    const folioIds = input.allocations.map((a) => a.folioId);
    const ref = input.referenceNo?.trim() || null;
    const desc = settlementLineDescriptions(input.channel, ref);

    const db = getDb();
    let result: SettlementResult;
    if (db) {
      try {
        result = await withSqlTransaction(async (tx) => {
          const replay = await tx<{ result: SettlementResult | null }>(
            `SELECT result FROM v2.ta_bulk_settlements
              WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
            [input.propertyId, input.idempotencyKey],
          );
          if (replay[0]?.result) return replay[0].result;

          await lockAgencyFolios(tx, input.propertyId, folioIds, { requireAgent: false });
          /* A concurrent submit with the same key may have committed while we waited on the locks. */
          const raced = await tx<{ result: SettlementResult | null }>(
            `SELECT result FROM v2.ta_bulk_settlements
              WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
            [input.propertyId, input.idempotencyKey],
          );
          if (raced[0]?.result) return raced[0].result;
          return settleAgentFoliosLockedTx(tx, input, ctx.actor.staffId);
        });
      } catch (err) {
        if (err instanceof CommandError) return { ok: false, error: err.message, code: err.code };
        const msg = err instanceof Error ? err.message : String(err);
        if (isUniqueViolation(msg)) {
          const replay = await queryParams<{ result: SettlementResult | null }>(
            `SELECT result FROM v2.ta_bulk_settlements
              WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
            [input.propertyId, input.idempotencyKey],
          );
          if (replay[0]?.result) return { ok: true, data: replay[0].result };
        }
        console.error("[group-billing] bulkAgentSettlement failed", { propertyId: input.propertyId, err: msg });
        return { ok: false, error: "SETTLEMENT_PERSIST_FAILED", code: "PERSIST" };
      }
      mirrorLinesToMemory(result.folios.flatMap((f) => f.lines));
    } else {
      const replayKey = `${input.propertyId}:${input.idempotencyKey}`;
      const replay = memorySettlementReplays.get(replayKey);
      if (replay) return { ok: true, data: replay };
      for (const id of folioIds) {
        const folio = store.folios.find((f) => f.id === id && f.propertyId === input.propertyId);
        if (!folio) return { ok: false, error: "Folio not found for this property", code: "NOT_FOUND" };
        if (folio.status !== "open") return { ok: false, error: `Folio is ${folio.status}`, code: "STATE" };
      }
      const plan = planBulkSettlement({
        cashReceived: input.cashReceived,
        tdsAmount: input.tdsAmount,
        allocations: input.allocations.map((a) => ({
          folioId: a.folioId,
          amount: a.amount,
          balance: memoryFolioBalance(a.folioId),
        })),
      });
      if (!plan.ok) return { ok: false, error: plan.error, code: "VALIDATION" };
      const now = new Date().toISOString();
      const folios: SettlementResult["folios"] = plan.lines.map((line) => {
        const acks: LineAck[] = [];
        if (line.cash > 0) {
          acks.push({
            id: crypto.randomUUID(),
            folioId: line.folioId,
            kind: "payment",
            description: desc.cash,
            netAmount: -line.cash,
            scAmount: 0,
            gstAmount: 0,
            totalAmount: -line.cash,
            postedAt: now,
          });
        }
        if (line.tds > 0) {
          acks.push({
            id: crypto.randomUUID(),
            folioId: line.folioId,
            kind: "payment",
            description: desc.tds,
            netAmount: -line.tds,
            scAmount: 0,
            gstAmount: 0,
            totalAmount: -line.tds,
            postedAt: now,
          });
        }
        return { folioId: line.folioId, lines: acks, balance: 0 };
      });
      mirrorLinesToMemory(folios.flatMap((f) => f.lines));
      for (const f of folios) f.balance = memoryFolioBalance(f.folioId);
      result = {
        settlementId: crypto.randomUUID(),
        total: plan.total,
        cashReceived: round2(input.cashReceived),
        tdsAmount: round2(input.tdsAmount),
        folios,
      };
      memorySettlementReplays.set(replayKey, result);
    }

    ctx.audit({
      action: "finance.bulkAgentSettlement",
      entityType: "ta_bulk_settlement",
      entityId: result.settlementId,
      after: { ...result, channel: input.channel, referenceNo: ref, agentName: input.agentName },
    });
    for (const f of result.folios) {
      for (const l of f.lines) {
        ctx.emit({
          type: "payment.received",
          aggregateType: "folio",
          aggregateId: f.folioId,
          payload: { paymentId: l.id, amount: -l.totalAmount, channel: input.channel },
        });
      }
      ctx.emit({
        type: "folio.balance_changed",
        aggregateType: "folio",
        aggregateId: f.folioId,
        payload: { delta: round2(f.lines.reduce((s, l) => s + l.totalAmount, 0)), balance: f.balance },
      });
    }
    return { ok: true, data: result };
  },
);

export type AgentSettlementInput = z.infer<typeof settlementSchema>;
export type { SettlementResult };
export { CommandError as SettlementError, mirrorLinesToMemory };

/** Lock the folios FOR UPDATE inside an open transaction, then post the settlement. */
export async function settleAgentFoliosTx(
  tx: TxQueryFn,
  input: AgentSettlementInput,
  actorStaffId: string,
): Promise<SettlementResult> {
  await lockAgencyFolios(tx, input.propertyId, input.allocations.map((a) => a.folioId), {
    requireAgent: false,
  });
  return settleAgentFoliosLockedTx(tx, input, actorStaffId);
}

/** Folios must already be locked by the caller. */
async function settleAgentFoliosLockedTx(
  tx: TxQueryFn,
  input: AgentSettlementInput,
  actorStaffId: string,
): Promise<SettlementResult> {
  const folioIds = input.allocations.map((a) => a.folioId);
  const ref = input.referenceNo?.trim() || null;
  const desc = settlementLineDescriptions(input.channel, ref);
  const method = paymentMethodForChannel(input.channel);
  const externalRef = `${input.channel}${ref ? `:${ref}` : ""}`;
  const balRows = await tx<{ folio_id: string; balance: string }>(
    `SELECT folio_id::text, COALESCE(SUM(total_amount), 0)::text AS balance
       FROM v2.folio_lines
      WHERE property_id = $1::uuid AND folio_id = ANY($2::uuid[])
      GROUP BY folio_id`,
    [input.propertyId, folioIds],
  );
  const balances = new Map(balRows.map((r) => [r.folio_id, Number(r.balance)]));
  const plan = planBulkSettlement({
    cashReceived: input.cashReceived,
    tdsAmount: input.tdsAmount,
    allocations: input.allocations.map((a) => ({
      folioId: a.folioId,
      amount: a.amount,
      balance: balances.get(a.folioId) ?? 0,
    })),
  });
  if (!plan.ok) throw new CommandError(plan.error, "VALIDATION");

  const settlementId = crypto.randomUUID();
  await tx(
    `INSERT INTO v2.ta_bulk_settlements
       (id, property_id, agent_id, agent_name, channel, reference_no, gross_amount, tds_amount,
        net_received, received_date, notes, created_by, idempotency_key)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, COALESCE($10::date, CURRENT_DATE),
             $11, $12, $13::uuid)`,
    [
      settlementId,
      input.propertyId,
      input.agentId ?? null,
      input.agentName,
      input.channel,
      ref,
      plan.total,
      round2(input.tdsAmount),
      round2(input.cashReceived),
      input.receivedDate ?? null,
      input.notes ?? null,
      actorStaffId,
      input.idempotencyKey,
    ],
  );

  const folios: SettlementResult["folios"] = [];
  for (const line of plan.lines) {
    const acks: LineAck[] = [];
    const legs: { amount: number; method: string; description: string }[] = [];
    if (line.cash > 0) legs.push({ amount: line.cash, method, description: desc.cash });
    if (line.tds > 0) legs.push({ amount: line.tds, method: TDS_PAYMENT_METHOD, description: desc.tds });
    let cashPaymentId: string | null = null;
    let tdsPaymentId: string | null = null;
    for (const leg of legs) {
      const paymentId = crypto.randomUUID();
      const key = crypto.randomUUID();
      await tx(
        `INSERT INTO v2.payments (id, property_id, folio_id, method, amount, idempotency_key, external_ref)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7)`,
        [paymentId, input.propertyId, line.folioId, leg.method, leg.amount, key, externalRef],
      );
      const ins = await tx<{ created_at: string }>(
        `INSERT INTO v2.folio_lines
           (id, property_id, folio_id, kind, description, net_amount, sc_amount, gst_amount, total_amount, idempotency_key)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'payment', $4, $5, 0, 0, $5, $6::uuid)
         RETURNING created_at::text`,
        [paymentId, input.propertyId, line.folioId, leg.description, -leg.amount, key],
      );
      if (leg.method === TDS_PAYMENT_METHOD) tdsPaymentId = paymentId;
      else cashPaymentId = paymentId;
      acks.push({
        id: paymentId,
        folioId: line.folioId,
        kind: "payment",
        description: leg.description,
        netAmount: -leg.amount,
        scAmount: 0,
        gstAmount: 0,
        totalAmount: -leg.amount,
        postedAt: ins[0]?.created_at ?? new Date().toISOString(),
      });
    }
    await tx(
      `INSERT INTO v2.ta_bulk_settlement_lines
         (settlement_id, property_id, folio_id, allocated_amount, cash_amount, tds_amount, payment_id, tds_payment_id)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, $8::uuid)`,
      [settlementId, input.propertyId, line.folioId, line.total, line.cash, line.tds, cashPaymentId, tdsPaymentId],
    );
    folios.push({
      folioId: line.folioId,
      lines: acks,
      balance: round2((balances.get(line.folioId) ?? 0) - line.total),
    });
  }
  const res: SettlementResult = {
    settlementId,
    total: plan.total,
    cashReceived: round2(input.cashReceived),
    tdsAmount: round2(input.tdsAmount),
    folios,
  };
  await tx(
    `UPDATE v2.ta_bulk_settlements SET result = $2::jsonb WHERE id = $1::uuid`,
    [settlementId, JSON.stringify(res)],
  );
  return res;
}

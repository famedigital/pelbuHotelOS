/**
 * Purchase bill register and post — server truth for /purchases.
 * Cash bills still require an open CFM advance. Stock lines receive in the same transaction.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertCashBillHasAdvance, permission, receiveQtyInBaseUnit } from "@hos-v2/domain";
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import { assertPermission, assertProperty, idempotencyKeySchema } from "../platform/command.js";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";
import { registerCommand } from "./registry.js";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function sessionOf(req: { headers: { authorization?: string } }) {
  return verifyDeskToken(bearerToken(req.headers.authorization));
}

function denyPurchaseRead(
  session: ReturnType<typeof verifyDeskToken>,
  reply: { code: (n: number) => { send: (b: unknown) => unknown } },
): boolean {
  if (!session) {
    reply.code(401).send({ ok: false, error: "Sign in required" });
    return true;
  }
  if (session.role === "hotel_desk") {
    reply.code(403).send({ ok: false, error: "Staff PIN unlock required for purchases" });
    return true;
  }
  return false;
}

function cashLawMessage(code: string): string {
  if (code === "CASH_REQUIRES_ADVANCE") return "Cash bill needs an open CFM advance";
  if (code === "ADVANCE_NOT_OPEN") return "That CFM advance is already reconciled";
  return code;
}

const lineSchema = z.object({
  itemName: z.string().trim().min(1).max(120),
  qty: z.number().positive(),
  unit: z.string().trim().min(1).max(24),
  unitCostBtn: z.number().nonnegative(),
  skuId: z.string().uuid().optional().nullable(),
  receiveUnit: z.enum(["carton", "bottle", "ea", "ml"]).optional().nullable(),
});

registerCommand("procurement.postBill", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      billNo: z.string().trim().min(1).max(64),
      billDate: ymd,
      supplierId: z.string().uuid().optional().nullable(),
      supplierName: z.string().trim().min(1).max(120),
      category: z.string().trim().min(1).max(80),
      taxable: z.number().min(0),
      gst: z.number().min(0),
      nonTaxable: z.number().min(0),
      paymentMode: z.enum(["cash", "bank", "card", "credit"]),
      journalNo: z.string().trim().max(64).optional().nullable(),
      advanceId: z.string().uuid().optional().nullable(),
      lines: z.array(lineSchema).max(200).default([]),
      idempotencyKey: idempotencyKeySchema,
    })
    .parse(raw);

  const denied =
    assertPermission(ctx.actor, permission("purchases", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const taxable = round2(input.taxable);
  const gst = round2(input.gst);
  const nonTaxable = round2(input.nonTaxable);
  const total = round2(taxable + gst + nonTaxable);
  if (!(total > 0)) return { ok: false, error: "Bill total must be greater than zero", code: "VALIDATION" };
  if (input.paymentMode === "credit" && !input.supplierId) {
    return { ok: false, error: "Credit bill needs a saved supplier", code: "VALIDATION" };
  }
  if (input.lines.length > 0) {
    const lineSum = round2(input.lines.reduce((s, l) => s + l.qty * l.unitCostBtn, 0));
    if (Math.abs(lineSum - round2(taxable + nonTaxable)) > 0.05) {
      return { ok: false, error: "Line totals must match the taxable amount", code: "VALIDATION" };
    }
  }

  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  try {
    const result = await withSqlTransaction(async (tx) => {
      const replay = await tx<{ id: string }>(
        `SELECT id::text FROM v2.procurement_bills
          WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      );
      if (replay[0]) return { id: replay[0].id, replay: true, total };

      let supplierName = input.supplierName;
      if (input.supplierId) {
        const sup = await tx<{ name: string }>(
          `SELECT name FROM v2.suppliers
            WHERE id = $1::uuid AND property_id = $2::uuid AND active
            FOR SHARE`,
          [input.supplierId, input.propertyId],
        );
        if (!sup[0]) throw new Error("Supplier not found for this property");
        supplierName = sup[0].name;
      }

      const dup = await tx<{ id: string }>(
        `SELECT id::text FROM v2.procurement_bills
          WHERE property_id = $1::uuid AND upper(bill_no) = upper($2)
            AND status <> 'void' AND voided_at IS NULL
            AND (
              ($3::uuid IS NOT NULL AND supplier_id = $3::uuid)
              OR ($3::uuid IS NULL AND lower(supplier_name) = lower($4))
            )`,
        [input.propertyId, input.billNo, input.supplierId ?? null, supplierName],
      );
      if (dup[0]) throw new Error(`Bill ${input.billNo} is already posted for this supplier`);

      if (input.paymentMode === "cash") {
        const adv = input.advanceId
          ? await tx<{
              id: string;
              status: string;
              amount_btn: string;
              spent_btn: string;
              change_returned_btn: string;
              property_id: string;
            }>(
              `SELECT id::text, status, amount_btn::text, spent_btn::text, change_returned_btn::text, property_id::text
                 FROM v2.procurement_advances
                WHERE id = $1::uuid AND property_id = $2::uuid
                FOR UPDATE`,
              [input.advanceId, input.propertyId],
            )
          : [];
        const row = adv[0];
        const law = assertCashBillHasAdvance({
          paymentMode: "cash",
          advanceId: input.advanceId,
          advance: row
            ? {
                id: row.id,
                amountBtn: Number(row.amount_btn),
                spentBtn: Number(row.spent_btn),
                changeReturnedBtn: Number(row.change_returned_btn),
                status: row.status as "open" | "reconciled",
              }
            : null,
        });
        if (!law.ok) throw new Error(cashLawMessage(law.error));
        const spent = round2(Number(row!.spent_btn) + total);
        const remaining = round2(Number(row!.amount_btn) - Number(row!.spent_btn) - Number(row!.change_returned_btn));
        if (total - remaining > 0.001) {
          throw new Error("Cash bill is more than the open advance");
        }
        await tx(
          `UPDATE v2.procurement_advances
              SET spent_btn = $1, version = version + 1
            WHERE id = $2::uuid AND property_id = $3::uuid`,
          [spent, row!.id, input.propertyId],
        );
      }

      const inserted = await tx<{ id: string }>(
        `INSERT INTO v2.procurement_bills
           (property_id, advance_id, supplier_id, bill_no, bill_date, supplier_name, category,
            taxable_btn, gst_btn, non_taxable_btn, grand_total_btn, payment_mode, journal_no,
            status, idempotency_key, entry_mode, items_status)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6, $7, $8, $9, $10, $11, $12, $13,
                 'posted', $14::uuid, $15, $16)
         RETURNING id::text`,
        [
          input.propertyId,
          input.paymentMode === "cash" ? input.advanceId : null,
          input.supplierId ?? null,
          input.billNo,
          input.billDate,
          supplierName,
          input.category,
          taxable,
          gst,
          nonTaxable,
          total,
          input.paymentMode,
          input.journalNo?.trim() || null,
          input.idempotencyKey,
          input.lines.length ? "itemized" : "quick",
          input.lines.length ? "itemized" : "needs_items",
        ],
      );
      const billId = inserted[0]!.id;

      for (const [i, line] of input.lines.entries()) {
        const lineTotal = round2(line.qty * line.unitCostBtn);
        await tx(
          `INSERT INTO v2.procurement_bill_items
             (property_id, bill_id, item_name, category, qty, unit, unit_cost_btn, line_total_btn, sku_id)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::uuid)`,
          [
            input.propertyId,
            billId,
            line.itemName,
            input.category,
            line.qty,
            line.unit,
            round2(line.unitCostBtn),
            lineTotal,
            line.skuId ?? null,
          ],
        );
        if (line.skuId) {
          await receiveSku(tx, {
            propertyId: input.propertyId,
            billId,
            billNo: input.billNo,
            idempotencyKey: input.idempotencyKey,
            index: i,
            skuId: line.skuId,
            itemName: line.itemName,
            qty: line.qty,
            unit: line.unit,
            receiveUnit: line.receiveUnit ?? null,
            lineTotal,
          });
        }
      }
      return { id: billId, replay: false, total };
    });

    if (!result.replay) {
      ctx.audit({
        action: "procurement.postBill",
        entityType: "procurement_bill",
        entityId: result.id,
        after: input,
      });
    }
    return { ok: true, data: result };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    ctx.audit({
      action: "procurement.postBill.failed",
      entityType: "procurement_bill",
      entityId: input.idempotencyKey,
      after: { error: msg },
    });
    return { ok: false, error: msg, code: "BILL_POST_FAILED" };
  }
});

async function receiveSku(
  tx: TxQueryFn,
  input: {
    propertyId: string;
    billId: string;
    billNo: string;
    idempotencyKey: string;
    index: number;
    skuId: string;
    itemName: string;
    qty: number;
    unit: string;
    receiveUnit: "carton" | "bottle" | "ea" | "ml" | null;
    lineTotal: number;
  },
) {
  const skuRows = await tx<{
    name: string;
    base_uom: string;
    pack_size: string | null;
    case_size: string | null;
  }>(
    `SELECT name, base_uom, pack_size::text, case_size::text
       FROM v2.inventory_skus
      WHERE id = $1::uuid AND property_id = $2::uuid AND active
      FOR UPDATE`,
    [input.skuId, input.propertyId],
  );
  const sku = skuRows[0];
  if (!sku) throw new Error(`Stock item for "${input.itemName}" was not found`);
  const bottleMl = sku.base_uom === "ml" && Number(sku.pack_size) > 0 ? Number(sku.pack_size) : null;
  const perCase = Number(sku.case_size) > 0 ? Math.round(Number(sku.case_size)) : null;
  const landed = receiveQtyInBaseUnit({
    unit: input.receiveUnit ?? (bottleMl ? "bottle" : "ea"),
    amount: input.qty,
    bottleSizeMl: bottleMl,
    bottlesPerCase: perCase,
  });
  if (!landed.ok) throw new Error(`${sku.name}: ${landed.error}`);
  const unitCostBase = Math.round((input.lineTotal / landed.baseQty) * 10_000) / 10_000;
  await tx(
    `INSERT INTO v2.stock_movements
       (property_id, sku_id, kind, reason, qty_delta, unit_cost, ref_type, ref_id, note, idempotency_key)
     VALUES ($1::uuid, $2::uuid, 'receive', 'purchase', $3, $4, 'procurement_bill', $5::uuid, $6, $7)`,
    [
      input.propertyId,
      input.skuId,
      landed.baseQty,
      unitCostBase,
      input.billId,
      `${input.billNo} · ${input.qty} ${input.receiveUnit ?? input.unit}`,
      `bill:${input.idempotencyKey}:${input.index}`,
    ],
  );
  await tx(
    `UPDATE v2.inventory_skus
        SET on_hand_qty = on_hand_qty + $1, cost_per_base = $2, updated_at = now()
      WHERE id = $3::uuid AND property_id = $4::uuid`,
    [landed.baseQty, unitCostBase, input.skuId, input.propertyId],
  );
}

registerCommand("procurement.voidBill", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      billId: z.string().uuid(),
      reason: z.string().trim().min(3).max(300),
    })
    .parse(raw);
  const denied =
    assertPermission(ctx.actor, permission("purchases", "write")) ??
    assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  const gate = requireDb();
  if (!gate.ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  try {
    const result = await withSqlTransaction(async (tx) => {
      const rows = await tx<{ id: string; voided_at: string | null; payment_mode: string; advance_id: string | null; grand_total_btn: string }>(
        `SELECT id::text, voided_at::text, payment_mode, advance_id::text, grand_total_btn::text
           FROM v2.procurement_bills
          WHERE id = $1::uuid AND property_id = $2::uuid
          FOR UPDATE`,
        [input.billId, input.propertyId],
      );
      const bill = rows[0];
      if (!bill) throw new Error("Bill not found");
      if (bill.voided_at) return { id: bill.id, replay: true };
      const moved = await tx<{ n: string }>(
        `SELECT count(*)::text AS n FROM v2.stock_movements
          WHERE property_id = $1::uuid AND ref_type = 'procurement_bill' AND ref_id = $2::uuid`,
        [input.propertyId, input.billId],
      );
      if (Number(moved[0]?.n ?? 0) > 0) {
        throw new Error("This bill already received stock. Reverse the stock journal before voiding.");
      }
      await tx(
        `UPDATE v2.procurement_bills
            SET status = 'void', voided_at = now(), void_reason = $1
          WHERE id = $2::uuid AND property_id = $3::uuid`,
        [input.reason, input.billId, input.propertyId],
      );
      if (bill.payment_mode === "cash" && bill.advance_id) {
        await tx(
          `UPDATE v2.procurement_advances
              SET spent_btn = GREATEST(0, spent_btn - $1), version = version + 1
            WHERE id = $2::uuid AND property_id = $3::uuid AND status = 'open'`,
          [Number(bill.grand_total_btn), bill.advance_id, input.propertyId],
        );
      }
      return { id: bill.id, replay: false };
    });
    if (!result.replay) {
      ctx.audit({
        action: "procurement.voidBill",
        entityType: "procurement_bill",
        entityId: result.id,
        after: input,
      });
    }
    return { ok: true, data: result };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg, code: "BILL_VOID_FAILED" };
  }
});

export async function registerProcurementBillRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/procurement/bills", async (req, reply) => {
    const session = sessionOf(req);
    if (denyPurchaseRead(session, reply) || !session) return;
    const gate = requireDb();
    if (!gate.ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const q = z.object({ from: ymd.optional(), to: ymd.optional() }).safeParse(req.query);
    if (!q.success) return reply.code(400).send({ ok: false, error: "from and to must be YYYY-MM-DD" });
    try {
      const rows = await queryParams<{
        id: string;
        bill_no: string;
        bill_date: string;
        supplier_name: string;
        category: string;
        taxable_btn: string;
        gst_btn: string;
        non_taxable_btn: string;
        grand_total_btn: string;
        payment_mode: string;
        journal_no: string | null;
        status: string;
        line_count: string;
      }>(
        `SELECT b.id::text, b.bill_no, b.bill_date::text, b.supplier_name, b.category,
                b.taxable_btn::text, b.gst_btn::text, b.non_taxable_btn::text, b.grand_total_btn::text,
                b.payment_mode, b.journal_no, b.status,
                (SELECT count(*)::text FROM v2.procurement_bill_items i WHERE i.bill_id = b.id) AS line_count
           FROM v2.procurement_bills b
          WHERE b.property_id = $1::uuid
            AND b.voided_at IS NULL AND b.status <> 'void'
            AND ($2::date IS NULL OR b.bill_date >= $2::date)
            AND ($3::date IS NULL OR b.bill_date <= $3::date)
          ORDER BY b.bill_date DESC, b.created_at DESC
          LIMIT 2000`,
        [session.propertyId, q.data.from ?? null, q.data.to ?? null],
      );
      return {
        ok: true as const,
        bills: rows.map((r) => ({
          id: r.id,
          billNo: r.bill_no,
          billDate: r.bill_date,
          supplierName: r.supplier_name,
          category: r.category,
          taxableBtn: Number(r.taxable_btn),
          gstBtn: Number(r.gst_btn),
          nonTaxableBtn: Number(r.non_taxable_btn),
          grandTotalBtn: Number(r.grand_total_btn),
          paymentMode: r.payment_mode,
          journalNo: r.journal_no,
          status: r.status,
          lineCount: Number(r.line_count) || 0,
        })),
      };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[procurement/bills]");
      return reply.code(500).send({ ok: false, error: "Could not load purchase bills" });
    }
  });

  app.get("/v1/procurement/bills/:id", async (req, reply) => {
    const session = sessionOf(req);
    if (denyPurchaseRead(session, reply) || !session) return;
    const gate = requireDb();
    if (!gate.ok) return reply.code(503).send({ ok: false, error: "DATABASE_REQUIRED" });
    const id = z.string().uuid().safeParse((req.params as { id?: string }).id);
    if (!id.success) return reply.code(400).send({ ok: false, error: "Bill id required" });
    try {
      const bills = await queryParams<{
        id: string;
        bill_no: string;
        bill_date: string;
        supplier_name: string;
        category: string;
        taxable_btn: string;
        gst_btn: string;
        non_taxable_btn: string;
        grand_total_btn: string;
        payment_mode: string;
        journal_no: string | null;
        status: string;
      }>(
        `SELECT id::text, bill_no, bill_date::text, supplier_name, category,
                taxable_btn::text, gst_btn::text, non_taxable_btn::text, grand_total_btn::text,
                payment_mode, journal_no, status
           FROM v2.procurement_bills
          WHERE id = $1::uuid AND property_id = $2::uuid`,
        [id.data, session.propertyId],
      );
      const bill = bills[0];
      if (!bill) return reply.code(404).send({ ok: false, error: "Bill not found" });
      const lines = await queryParams<{
        id: string;
        item_name: string;
        qty: string;
        unit: string;
        unit_cost_btn: string;
        line_total_btn: string;
      }>(
        `SELECT id::text, item_name, qty::text, unit, unit_cost_btn::text, line_total_btn::text
           FROM v2.procurement_bill_items
          WHERE bill_id = $1::uuid AND property_id = $2::uuid
          ORDER BY item_name`,
        [id.data, session.propertyId],
      );
      return {
        ok: true as const,
        bill: {
          id: bill.id,
          billNo: bill.bill_no,
          billDate: bill.bill_date,
          supplierName: bill.supplier_name,
          category: bill.category,
          taxableBtn: Number(bill.taxable_btn),
          gstBtn: Number(bill.gst_btn),
          nonTaxableBtn: Number(bill.non_taxable_btn),
          grandTotalBtn: Number(bill.grand_total_btn),
          paymentMode: bill.payment_mode,
          journalNo: bill.journal_no,
          status: bill.status,
          lines: lines.map((l) => ({
            id: l.id,
            itemName: l.item_name,
            qty: Number(l.qty),
            unit: l.unit,
            unitCostBtn: Number(l.unit_cost_btn),
            lineTotalBtn: Number(l.line_total_btn),
          })),
        },
      };
    } catch (err) {
      req.log.error({ err, propertyId: session.propertyId }, "[procurement/bill]");
      return reply.code(500).send({ ok: false, error: "Could not load the purchase bill" });
    }
  });
}

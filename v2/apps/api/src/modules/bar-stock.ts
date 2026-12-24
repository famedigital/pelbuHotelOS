/**
 * Bar stock control (anti-misuse).
 *
 * Expected = Opening + Received − POS sold − Logged issues; Variance = Counted − Expected.
 * - Purchases land as `receive` movements (carton → bottles → ml) in one transaction.
 * - Every non-sale reduction is a `bar_issues` row + `issue` movement with a reason;
 *   staff drinks and comps need a manager PIN.
 * - Shift counts are blind: no expected value leaves the server while a count is a draft.
 *   Submit needs the outgoing and incoming bartender PINs; accept (manager) journals each
 *   gap as a `count` movement — sales and purchases are never edited.
 */
import { queryParams, requireDb, withSqlTransaction, type TxQueryFn } from "@hos-v2/db";
import {
  BAR_GROUPS,
  BAR_ISSUE_REASONS,
  barIssueNeedsManagerPin,
  barVarianceAlert,
  catalogDraftsFromBarMenu,
  countedMl,
  DEFAULT_PEK_ML,
  expectedMlForWindow,
  permission,
  receiveQtyInBaseUnit,
  stockDisplay,
  varianceFor,
  type BarIssueReason,
} from "@hos-v2/domain";
import { z } from "zod";
import {
  assertPermission,
  assertProperty,
  idempotencyKeySchema,
  type CommandContext,
  type CommandResult,
} from "../platform/command.js";
import { verifyManagerPinForProperty, verifyStaffPinForProperty } from "./auth-pin.js";
import { notifyOpsAlert } from "./hermes/hermes-notifier.js";
import { registerCommand } from "./registry.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROPERTY_TZ = "Asia/Thimphu";

class BarError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

function n(v: string | number | null | undefined): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function posOrNull(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : null;
}

function staffUuid(ctx: CommandContext): string | null {
  return UUID_RE.test(ctx.actor.staffId) ? ctx.actor.staffId : null;
}

function gate(ctx: CommandContext, propertyId: string, key: string): CommandResult<never> | null {
  const [mod, action] = key.split(".") as [string, string];
  const denied = assertPermission(ctx.actor, permission(mod, action)) ?? assertProperty(ctx.actor, propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };
  return null;
}

function failure(e: unknown, scope: string): CommandResult<never> {
  if (e instanceof BarError) return { ok: false, error: e.message, code: e.code };
  if (e instanceof z.ZodError) {
    return { ok: false, error: e.issues.map((i) => i.message).join("; "), code: "VALIDATION" };
  }
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`[bar-stock] ${scope}`, msg);
  return { ok: false, error: `${scope} failed: ${msg}`, code: "BAR_PERSIST" };
}

type SkuRow = {
  id: string;
  code: string;
  name: string;
  base_uom: string;
  pack_size: string | number | null;
  case_size: string | number | null;
  pour_ml: string | number | null;
  on_hand_qty: string | number;
  cost_per_base: string | number;
  peg_price: string | number | null;
  sell_price: string | number | null;
  par_level: string | number;
  bar_group: string | null;
  shelf_order: number;
  reorder_level: string | number;
};

const SKU_COLS = `s.id::text, s.code, s.name, s.base_uom, s.pack_size, s.case_size, s.pour_ml, s.on_hand_qty,
  s.cost_per_base, s.peg_price, s.sell_price, s.par_level, s.bar_group, s.shelf_order, s.reorder_level`;

/** Bottle ml only for ml-ledger SKUs (spirits/wine); beer counts in bottles. */
function bottleMlOf(s: SkuRow): number | null {
  return s.base_uom === "ml" ? posOrNull(s.pack_size) : null;
}

function caseSizeOf(s: SkuRow): number | null {
  const c = posOrNull(s.case_size);
  return c != null ? Math.round(c) : null;
}

function pourOf(s: SkuRow): number {
  return posOrNull(s.pour_ml) ?? DEFAULT_PEK_ML;
}

async function lockSkus(q: TxQueryFn, propertyId: string, skuIds: string[]): Promise<Map<string, SkuRow>> {
  const rows = await q<SkuRow>(
    `SELECT ${SKU_COLS} FROM v2.inventory_skus s
      WHERE s.property_id = $1::uuid AND s.id = ANY($2::uuid[]) AND s.active
      ORDER BY s.id
      FOR UPDATE`,
    [propertyId, [...new Set(skuIds)]],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

async function postMovement(
  q: TxQueryFn,
  m: {
    propertyId: string;
    skuId: string;
    kind: "receive" | "issue" | "count";
    reason: string;
    qtyDelta: number;
    unitCost?: number | null;
    refType: string;
    refId?: string | null;
    note: string;
    idempotencyKey: string;
    staffId: string | null;
  },
): Promise<{ id: string; inserted: boolean }> {
  const ins = await q<{ id: string }>(
    `INSERT INTO v2.stock_movements
       (property_id, sku_id, kind, reason, qty_delta, unit_cost, ref_type, ref_id, note,
        idempotency_key, created_by_staff_id)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid, $9, $10, $11::uuid)
     ON CONFLICT (property_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
     RETURNING id::text`,
    [
      m.propertyId,
      m.skuId,
      m.kind,
      m.reason,
      m.qtyDelta,
      m.unitCost ?? null,
      m.refType,
      m.refId && UUID_RE.test(m.refId) ? m.refId : null,
      m.note,
      m.idempotencyKey,
      m.staffId,
    ],
  );
  if (ins[0]) {
    await q(
      `UPDATE v2.inventory_skus SET on_hand_qty = on_hand_qty + $3, updated_at = now()
        WHERE id = $1::uuid AND property_id = $2::uuid`,
      [m.skuId, m.propertyId, m.qtyDelta],
    );
    return { id: ins[0].id, inserted: true };
  }
  const prior = await q<{ id: string }>(
    `SELECT id::text FROM v2.stock_movements WHERE property_id = $1::uuid AND idempotency_key = $2`,
    [m.propertyId, m.idempotencyKey],
  );
  return { id: prior[0]?.id ?? "", inserted: false };
}

/* ── Purchases: receive cartons / bottles into the ledger ─────────────────── */

const receiveLineSchema = z.object({
  skuId: z.string().uuid(),
  unit: z.enum(["carton", "bottle", "ea", "ml"]),
  qty: z.number().positive().max(100_000),
  unitCostBtn: z.number().nonnegative().max(10_000_000).optional(),
});

registerCommand("inventory.receivePurchase", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      billRef: z.string().trim().min(1).max(80),
      supplierName: z.string().trim().max(120).optional(),
      lines: z.array(receiveLineSchema).min(1).max(200),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const canReceive =
    assertPermission(ctx.actor, permission("purchases", "write")) == null ||
    assertPermission(ctx.actor, permission("stock", "write")) == null;
  if (!canReceive) {
    return assertPermission(ctx.actor, permission("purchases", "write")) as CommandResult<never>;
  }
  const denied = assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;
  if (!requireDb().ok) return { ok: false, error: "DATABASE_REQUIRED", code: "DATABASE_REQUIRED" };

  try {
    const staff = staffUuid(ctx);
    const out = await withSqlTransaction(async (q) => {
      const skus = await lockSkus(
        q,
        input.propertyId,
        input.lines.map((l) => l.skuId),
      );
      const results: Array<{ skuId: string; baseQty: number; onHand: number; replay: boolean }> = [];
      for (const [i, line] of input.lines.entries()) {
        const sku = skus.get(line.skuId);
        if (!sku) throw new BarError("Stock item not found for this property", "SKU");
        const landed = receiveQtyInBaseUnit({
          unit: line.unit,
          amount: line.qty,
          bottleSizeMl: bottleMlOf(sku),
          bottlesPerCase: caseSizeOf(sku),
        });
        if (!landed.ok) throw new BarError(`${sku.name}: ${landed.error}`, "UNIT");
        if (line.unit === "ml" && sku.base_uom !== "ml") {
          throw new BarError(`${sku.name} is counted in bottles, not ml`, "UNIT");
        }
        const unitCostBase =
          line.unitCostBtn != null && line.unitCostBtn > 0
            ? Math.round((line.unitCostBtn * line.qty) / landed.baseQty * 10_000) / 10_000
            : null;
        const moved = await postMovement(q, {
          propertyId: input.propertyId,
          skuId: sku.id,
          kind: "receive",
          reason: "purchase",
          qtyDelta: landed.baseQty,
          unitCost: unitCostBase,
          refType: "procurement_bill",
          note: `${input.billRef}${input.supplierName ? ` · ${input.supplierName}` : ""} · ${line.qty} ${line.unit}`,
          idempotencyKey: `purchase:${input.idempotencyKey}:${i}`,
          staffId: staff,
        });
        if (moved.inserted && unitCostBase != null) {
          await q(
            `UPDATE v2.inventory_skus SET cost_per_base = $3 WHERE id = $1::uuid AND property_id = $2::uuid`,
            [sku.id, input.propertyId, unitCostBase],
          );
        }
        const after = await q<{ on_hand_qty: string }>(
          `SELECT on_hand_qty::text FROM v2.inventory_skus WHERE id = $1::uuid AND property_id = $2::uuid`,
          [sku.id, input.propertyId],
        );
        results.push({ skuId: sku.id, baseQty: landed.baseQty, onHand: n(after[0]?.on_hand_qty), replay: !moved.inserted });
      }
      return results;
    });
    if (out.some((r) => !r.replay)) {
      ctx.audit({
        action: "inventory.receivePurchase",
        entityType: "procurement_bill",
        entityId: input.billRef,
        after: { lines: out },
      });
    }
    return { ok: true, data: { lines: out } };
  } catch (e) {
    return failure(e, "Receive purchase");
  }
});

/* ── Setup: POS bar menu → tracked bottles (no invented qty) ─────────────── */

registerCommand("bar.setup.fromMenu", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "stock.write");
  if (denied) return denied;
  try {
    const menu = await queryParams<{
      name: string;
      category: string;
      station: string | null;
      sell_size: string | null;
      inventory_sku_code: string | null;
      net_price: string | number;
    }>(
      `SELECT name, category, station, sell_size, inventory_sku_code, net_price
         FROM v2.menu_items
        WHERE property_id = $1::uuid AND active
        ORDER BY name`,
      [input.propertyId],
    );
    const drafts = catalogDraftsFromBarMenu(
      menu.map((m) => ({
        name: m.name,
        category: m.category,
        station: m.station,
        sellSize: m.sell_size,
        inventorySkuCode: m.inventory_sku_code,
        netPrice: n(m.net_price),
      })),
    );
    if (drafts.length === 0) {
      return {
        ok: false,
        error: "No bar bottles on the menu to set up. Add bottle or peg items with a stock code first.",
        code: "EMPTY_MENU",
      };
    }
    const out = await withSqlTransaction(async (q) => {
      let created = 0;
      let updated = 0;
      const codes: string[] = [];
      for (const [i, d] of drafts.entries()) {
        const rows = await q<{ id: string; inserted: boolean }>(
          `INSERT INTO v2.inventory_skus
             (property_id, code, name, category, base_uom, pack_uom, pack_size, case_size, pour_ml,
              peg_price, sell_price, track_bar, bar_group, shelf_order, active, updated_at)
           VALUES ($1::uuid, $2, $3, 'bar', $4, 'bottle', $5, $6, $7, $8, $9, true, $10, $11, true, now())
           ON CONFLICT (property_id, code) DO UPDATE SET
             name = EXCLUDED.name,
             category = 'bar',
             base_uom = EXCLUDED.base_uom,
             pack_uom = EXCLUDED.pack_uom,
             pack_size = COALESCE(EXCLUDED.pack_size, v2.inventory_skus.pack_size),
             case_size = COALESCE(EXCLUDED.case_size, v2.inventory_skus.case_size),
             pour_ml = COALESCE(EXCLUDED.pour_ml, v2.inventory_skus.pour_ml),
             peg_price = COALESCE(EXCLUDED.peg_price, v2.inventory_skus.peg_price),
             sell_price = COALESCE(EXCLUDED.sell_price, v2.inventory_skus.sell_price),
             track_bar = true,
             bar_group = COALESCE(EXCLUDED.bar_group, v2.inventory_skus.bar_group),
             shelf_order = EXCLUDED.shelf_order,
             active = true,
             updated_at = now()
           RETURNING id::text, (xmax = 0) AS inserted`,
          [
            input.propertyId,
            d.code,
            d.name,
            d.baseUom,
            d.packSizeMl,
            d.caseSize,
            d.pourMl,
            d.pegPriceNu,
            d.sellPriceNu,
            d.barGroup,
            i + 1,
          ],
        );
        const row = rows[0];
        if (!row) throw new BarError(`Could not save bottle ${d.code}`, "SKU");
        if (row.inserted) created += 1;
        else updated += 1;
        codes.push(d.code);
      }
      return { created, updated, tracked: codes.length, codes };
    });
    ctx.audit({
      action: "bar.setup.fromMenu",
      entityType: "inventory_sku",
      entityId: input.propertyId,
      after: { created: out.created, updated: out.updated, tracked: out.tracked, idempotencyKey: input.idempotencyKey },
    });
    return { ok: true, data: out };
  } catch (e) {
    return failure(e, "Set up bar bottles");
  }
});

/* ── Bar SKU settings ────────────────────────────────────────────────────── */

registerCommand("bar.skus.update", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      skuId: z.string().uuid(),
      trackBar: z.boolean().optional(),
      barGroup: z.enum(BAR_GROUPS).nullable().optional(),
      parLevel: z.number().nonnegative().max(10_000_000).optional(),
      shelfOrder: z.number().int().min(0).max(100_000).optional(),
      pegPriceNu: z.number().nonnegative().max(1_000_000).nullable().optional(),
      sellPriceNu: z.number().nonnegative().max(10_000_000).nullable().optional(),
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "stock.write");
  if (denied) return denied;
  try {
    const rows = await queryParams<{ id: string }>(
      `UPDATE v2.inventory_skus SET
         track_bar = coalesce($3, track_bar),
         bar_group = CASE WHEN $4::boolean THEN $5 ELSE bar_group END,
         par_level = coalesce($6, par_level),
         shelf_order = coalesce($7, shelf_order),
         peg_price = CASE WHEN $8::boolean THEN $9 ELSE peg_price END,
         sell_price = CASE WHEN $10::boolean THEN $11 ELSE sell_price END,
         updated_at = now()
       WHERE id = $1::uuid AND property_id = $2::uuid
       RETURNING id::text`,
      [
        input.skuId,
        input.propertyId,
        input.trackBar ?? null,
        input.barGroup !== undefined,
        input.barGroup ?? null,
        input.parLevel ?? null,
        input.shelfOrder ?? null,
        input.pegPriceNu !== undefined,
        input.pegPriceNu ?? null,
        input.sellPriceNu !== undefined,
        input.sellPriceNu ?? null,
      ],
    );
    if (!rows[0]) return { ok: false, error: "Stock item not found", code: "SKU" };
    ctx.audit({ action: "bar.skus.update", entityType: "inventory_sku", entityId: input.skuId, after: input });
    return { ok: true, data: { skuId: input.skuId } };
  } catch (e) {
    return failure(e, "Update bar item");
  }
});

/* ── Issues: staff drink / spill / comp … ───────────────────────────────── */

registerCommand("bar.issue", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      skuId: z.string().uuid(),
      unit: z.enum(["peg", "bottle", "ml"]),
      qty: z.number().positive().max(10_000),
      reason: z.enum(BAR_ISSUE_REASONS),
      forStaffId: z.string().uuid().optional(),
      note: z.string().trim().max(300).default(""),
      managerPin: z.string().max(8).optional(),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "pos.write");
  if (denied) return denied;
  const reason: BarIssueReason = input.reason;
  if (reason === "staff_drink" && !input.forStaffId) {
    return { ok: false, error: "Pick which staff member had the drink", code: "STAFF" };
  }
  let approvedBy: string | null = null;
  if (barIssueNeedsManagerPin(reason)) {
    const pin = await verifyManagerPinForProperty(input.propertyId, input.managerPin);
    if (!pin.ok) return { ok: false, error: "Manager PIN required for staff drinks and comps", code: "PIN" };
    approvedBy = pin.staffId;
  }
  if (reason !== "staff_drink" && !input.note && (reason === "breakage" || reason === "transfer_out")) {
    return { ok: false, error: "Add a short note for breakage / transfer", code: "NOTE" };
  }

  try {
    const staff = staffUuid(ctx);
    const out = await withSqlTransaction(async (q) => {
      const prior = await q<{ id: string; qty_ml: string }>(
        `SELECT id::text, qty_ml::text FROM v2.bar_issues WHERE property_id = $1::uuid AND idempotency_key = $2::uuid`,
        [input.propertyId, input.idempotencyKey],
      );
      if (prior[0]) return { issueId: prior[0].id, qtyBase: n(prior[0].qty_ml), replay: true, onHand: null };
      const sku = (await lockSkus(q, input.propertyId, [input.skuId])).get(input.skuId);
      if (!sku) throw new BarError("Stock item not found", "SKU");
      const bottleMl = bottleMlOf(sku);
      let qtyBase: number;
      if (input.unit === "peg") {
        if (bottleMl == null) throw new BarError(`${sku.name} is counted in bottles — log bottles, not pegs`, "UNIT");
        qtyBase = Math.round(input.qty * pourOf(sku) * 1000) / 1000;
      } else if (input.unit === "bottle") {
        if (!Number.isInteger(input.qty)) throw new BarError("Bottles must be whole", "UNIT");
        qtyBase = bottleMl != null ? input.qty * bottleMl : input.qty;
      } else {
        if (bottleMl == null) throw new BarError(`${sku.name} is counted in bottles, not ml`, "UNIT");
        qtyBase = input.qty;
      }
      if (n(sku.on_hand_qty) + 1e-9 < qtyBase) {
        throw new BarError(
          `${sku.name}: shelf ledger has ${n(sku.on_hand_qty)} but issue needs ${qtyBase}. Count the bar first.`,
          "STOCK_SHORT",
        );
      }
      const moved = await postMovement(q, {
        propertyId: input.propertyId,
        skuId: sku.id,
        kind: "issue",
        reason,
        qtyDelta: -qtyBase,
        refType: "bar_issue",
        note: `${reason.replace("_", " ")} · ${input.qty} ${input.unit}${input.note ? ` · ${input.note}` : ""}`,
        idempotencyKey: `bar_issue:${input.idempotencyKey}`,
        staffId: staff,
      });
      const ins = await q<{ id: string }>(
        `INSERT INTO v2.bar_issues
           (property_id, sku_id, qty_ml, reason, for_staff_id, approved_by_staff_id, logged_by_staff_id,
            note, movement_id, idempotency_key)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::uuid, $7::uuid, $8, $9::uuid, $10::uuid)
         RETURNING id::text`,
        [
          input.propertyId,
          sku.id,
          qtyBase,
          reason,
          input.forStaffId ?? null,
          approvedBy,
          staff,
          input.note,
          moved.id,
          input.idempotencyKey,
        ],
      );
      return {
        issueId: ins[0]!.id,
        qtyBase,
        replay: false,
        onHand: Math.round((n(sku.on_hand_qty) - qtyBase) * 1000) / 1000,
      };
    });
    if (!out.replay) {
      ctx.audit({
        action: "bar.issue",
        entityType: "bar_issue",
        entityId: out.issueId,
        after: { skuId: input.skuId, reason, qtyBase: out.qtyBase, forStaffId: input.forStaffId, approvedBy },
      });
    }
    return { ok: true, data: out };
  } catch (e) {
    return failure(e, "Log bar issue");
  }
});

/* ── Blind shift counts ─────────────────────────────────────────────────── */

type CountRow = {
  id: string;
  status: "draft" | "submitted" | "accepted";
  kind: "shift" | "opening";
  outgoing_staff_id: string | null;
  incoming_staff_id: string | null;
  window_start: string | null;
  started_at: string;
  submitted_at: string | null;
  accepted_at: string | null;
  variance_nu: string | null;
  note: string;
};

const COUNT_COLS = `c.id::text, c.status, c.kind, c.outgoing_staff_id::text, c.incoming_staff_id::text,
  c.window_start::text, c.started_at::text, c.submitted_at::text, c.accepted_at::text, c.variance_nu::text, c.note`;

type CountLineRow = {
  sku_id: string;
  sealed_cartons: number;
  full_bottles: number;
  open_tenths: number[];
  counted_ml: string;
  opening_ml: string | null;
  received_ml: string | null;
  sold_ml: string | null;
  issued_ml: string | null;
  expected_ml: string | null;
  variance_ml: string | null;
  variance_nu: string | null;
  variance_cost_nu: string | null;
};

async function trackedSkus(q: TxQueryFn, propertyId: string, lock: boolean): Promise<SkuRow[]> {
  return q<SkuRow>(
    `SELECT ${SKU_COLS} FROM v2.inventory_skus s
      WHERE s.property_id = $1::uuid AND s.active AND s.track_bar
      ORDER BY ${lock ? "s.id" : "s.shelf_order, s.name"}
      ${lock ? "FOR UPDATE" : ""}`,
    [propertyId],
  );
}

/** Count sheet item without any ledger figure (blind). */
function blindSku(s: SkuRow) {
  return {
    skuId: s.id,
    code: s.code,
    name: s.name,
    barGroup: s.bar_group,
    shelfOrder: s.shelf_order,
    bottleMl: bottleMlOf(s),
    caseSize: caseSizeOf(s),
    pourMl: pourOf(s),
  };
}

function lineDto(l: CountLineRow, reveal: boolean) {
  const base = {
    skuId: l.sku_id,
    sealedCartons: l.sealed_cartons,
    fullBottles: l.full_bottles,
    openTenths: l.open_tenths ?? [],
    countedBase: n(l.counted_ml),
  };
  if (!reveal) return base;
  return {
    ...base,
    openingBase: n(l.opening_ml),
    receivedBase: n(l.received_ml),
    soldBase: n(l.sold_ml),
    issuedBase: n(l.issued_ml),
    expectedBase: n(l.expected_ml),
    varianceBase: n(l.variance_ml),
    varianceNu: n(l.variance_nu),
    varianceCostNu: n(l.variance_cost_nu),
  };
}

async function staffNames(propertyId: string, ids: Array<string | null>): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((x): x is string => Boolean(x && UUID_RE.test(x))))];
  if (clean.length === 0) return new Map();
  const rows = await queryParams<{ id: string; display_name: string }>(
    `SELECT id::text, display_name FROM v2.staff WHERE property_id = $1::uuid AND id = ANY($2::uuid[])`,
    [propertyId, clean],
  );
  return new Map(rows.map((r) => [r.id, r.display_name]));
}

async function loadCount(propertyId: string, countId: string | null, revealAllowed: boolean) {
  const rows = await queryParams<CountRow>(
    countId
      ? `SELECT ${COUNT_COLS} FROM v2.bar_counts c WHERE c.property_id = $1::uuid AND c.id = $2::uuid`
      : `SELECT ${COUNT_COLS} FROM v2.bar_counts c
          WHERE c.property_id = $1::uuid AND c.status IN ('draft', 'submitted')
          ORDER BY c.started_at DESC LIMIT 1`,
    countId ? [propertyId, countId] : [propertyId],
  );
  const count = rows[0];
  if (!count) return null;
  const lines = await queryParams<CountLineRow>(
    `SELECT sku_id::text, sealed_cartons, full_bottles, open_tenths, counted_ml::text, opening_ml::text,
            received_ml::text, sold_ml::text, issued_ml::text, expected_ml::text, variance_ml::text,
            variance_nu::text, variance_cost_nu::text
       FROM v2.bar_count_lines WHERE property_id = $1::uuid AND count_id = $2::uuid`,
    [propertyId, count.id],
  );
  const skus = await queryParams<SkuRow>(
    `SELECT ${SKU_COLS} FROM v2.inventory_skus s
      WHERE s.property_id = $1::uuid AND s.active AND s.track_bar ORDER BY s.shelf_order, s.name`,
    [propertyId],
  );
  const names = await staffNames(propertyId, [count.outgoing_staff_id, count.incoming_staff_id]);
  const reveal = revealAllowed && count.status !== "draft";
  return {
    id: count.id,
    status: count.status,
    kind: count.kind,
    outgoingStaffId: count.outgoing_staff_id,
    outgoingName: count.outgoing_staff_id ? (names.get(count.outgoing_staff_id) ?? null) : null,
    incomingStaffId: count.incoming_staff_id,
    incomingName: count.incoming_staff_id ? (names.get(count.incoming_staff_id) ?? null) : null,
    startedAt: count.started_at,
    submittedAt: count.submitted_at,
    acceptedAt: count.accepted_at,
    varianceNu: reveal && count.variance_nu != null ? n(count.variance_nu) : null,
    note: count.note,
    items: skus.map(blindSku),
    lines: lines.map((l) => lineDto(l, reveal)),
    revealed: reveal,
  };
}

function canSeeLedger(ctx: CommandContext): boolean {
  return assertPermission(ctx.actor, permission("stock", "write")) == null;
}

registerCommand("bar.count.current", async (raw, ctx) => {
  const input = z
    .object({ propertyId: z.string().uuid(), countId: z.string().uuid().optional() })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "pos.write");
  if (denied) return denied;
  try {
    const count = await loadCount(input.propertyId, input.countId ?? null, canSeeLedger(ctx));
    const staff = await queryParams<{ id: string; display_name: string; role: string }>(
      `SELECT id::text, display_name, role FROM v2.staff
        WHERE property_id = $1::uuid AND active AND pin_hash IS NOT NULL ORDER BY display_name`,
      [input.propertyId],
    );
    const items = count
      ? count.items
      : (
          await queryParams<SkuRow>(
            `SELECT ${SKU_COLS} FROM v2.inventory_skus s
              WHERE s.property_id = $1::uuid AND s.active AND s.track_bar ORDER BY s.shelf_order, s.name`,
            [input.propertyId],
          )
        ).map(blindSku);
    return {
      ok: true,
      data: {
        count,
        items,
        staff: staff.map((s) => ({ id: s.id, name: s.display_name, role: s.role })),
      },
    };
  } catch (e) {
    return failure(e, "Load bar count");
  }
});

registerCommand("bar.count.start", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      kind: z.enum(["shift", "opening"]).default("shift"),
      outgoingStaffId: z.string().uuid().optional(),
      note: z.string().trim().max(300).default(""),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "pos.write");
  if (denied) return denied;
  if (input.kind === "opening" && !canSeeLedger(ctx)) {
    return { ok: false, error: "Only a manager can start the opening bar count", code: "FORBIDDEN" };
  }
  try {
    const countId = await withSqlTransaction(async (q) => {
      await q(`SELECT pg_advisory_xact_lock(hashtext('bar_count:' || $1::text))`, [input.propertyId]);
      const open = await q<{ id: string }>(
        `SELECT id::text FROM v2.bar_counts WHERE property_id = $1::uuid AND status IN ('draft', 'submitted') LIMIT 1`,
        [input.propertyId],
      );
      if (open[0]) return open[0].id;
      const tracked = await q<{ c: string }>(
        `SELECT count(*)::text AS c FROM v2.inventory_skus WHERE property_id = $1::uuid AND active AND track_bar`,
        [input.propertyId],
      );
      if (n(tracked[0]?.c) === 0) {
        throw new BarError("No bar items are tracked yet. Turn on “Bar board” for bottles in Bar Stock.", "EMPTY");
      }
      const last = await q<{ accepted_at: string | null }>(
        `SELECT accepted_at::text FROM v2.bar_counts
          WHERE property_id = $1::uuid AND status = 'accepted' ORDER BY accepted_at DESC LIMIT 1`,
        [input.propertyId],
      );
      const ins = await q<{ id: string }>(
        `INSERT INTO v2.bar_counts
           (property_id, kind, outgoing_staff_id, started_by_staff_id, window_start, note, idempotency_key)
         VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5::timestamptz, $6, $7::uuid)
         ON CONFLICT (property_id, idempotency_key) DO UPDATE SET note = v2.bar_counts.note
         RETURNING id::text`,
        [
          input.propertyId,
          input.kind,
          input.outgoingStaffId ?? staffUuid(ctx),
          staffUuid(ctx),
          last[0]?.accepted_at ?? null,
          input.note,
          input.idempotencyKey,
        ],
      );
      return ins[0]!.id;
    });
    const count = await loadCount(input.propertyId, countId, canSeeLedger(ctx));
    ctx.audit({ action: "bar.count.start", entityType: "bar_count", entityId: countId, after: { kind: input.kind } });
    return { ok: true, data: { count } };
  } catch (e) {
    return failure(e, "Start bar count");
  }
});

registerCommand("bar.count.saveLines", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      countId: z.string().uuid(),
      lines: z
        .array(
          z.object({
            skuId: z.string().uuid(),
            sealedCartons: z.number().int().min(0).max(10_000),
            fullBottles: z.number().int().min(0).max(100_000),
            openTenths: z.array(z.number().int().min(0).max(9)).max(12),
          }),
        )
        .min(1)
        .max(500),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "pos.write");
  if (denied) return denied;
  try {
    const saved = await withSqlTransaction(async (q) => {
      const cnt = await q<{ status: string }>(
        `SELECT status FROM v2.bar_counts WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
        [input.countId, input.propertyId],
      );
      if (!cnt[0]) throw new BarError("Bar count not found", "COUNT");
      if (cnt[0].status !== "draft") throw new BarError("This count is already submitted", "COUNT_LOCKED");
      const skus = await q<SkuRow>(
        `SELECT ${SKU_COLS} FROM v2.inventory_skus s
          WHERE s.property_id = $1::uuid AND s.id = ANY($2::uuid[]) AND s.active AND s.track_bar`,
        [input.propertyId, input.lines.map((l) => l.skuId)],
      );
      const bySku = new Map(skus.map((s) => [s.id, s]));
      for (const line of input.lines) {
        const sku = bySku.get(line.skuId);
        if (!sku) throw new BarError("Item is not on the bar board", "SKU");
        const counted = countedMl({
          sealedCartons: line.sealedCartons,
          fullBottles: line.fullBottles,
          openTenths: line.openTenths,
          caseSize: caseSizeOf(sku),
          bottleMl: bottleMlOf(sku),
        });
        if (!counted.ok) throw new BarError(`${sku.name}: ${counted.error}`, "COUNT_INPUT");
        await q(
          `INSERT INTO v2.bar_count_lines
             (property_id, count_id, sku_id, sealed_cartons, full_bottles, open_tenths, counted_ml, updated_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::smallint[], $7, now())
           ON CONFLICT (count_id, sku_id) DO UPDATE SET
             sealed_cartons = EXCLUDED.sealed_cartons,
             full_bottles = EXCLUDED.full_bottles,
             open_tenths = EXCLUDED.open_tenths,
             counted_ml = EXCLUDED.counted_ml,
             updated_at = now()`,
          [
            input.propertyId,
            input.countId,
            sku.id,
            line.sealedCartons,
            line.fullBottles,
            line.openTenths,
            counted.baseQty,
          ],
        );
      }
      await q(`UPDATE v2.bar_counts SET version = version + 1 WHERE id = $1::uuid`, [input.countId]);
      return input.lines.length;
    });
    return { ok: true, data: { saved } };
  } catch (e) {
    return failure(e, "Save bar count");
  }
});

registerCommand("bar.count.submit", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      countId: z.string().uuid(),
      outgoingStaffId: z.string().uuid(),
      outgoingPin: z.string().max(8),
      incomingStaffId: z.string().uuid(),
      incomingPin: z.string().max(8),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "pos.write");
  if (denied) return denied;
  if (input.outgoingStaffId === input.incomingStaffId) {
    return { ok: false, error: "Outgoing and incoming bartender must be two different people", code: "SIGN" };
  }
  const out = await verifyStaffPinForProperty(input.propertyId, input.outgoingStaffId, input.outgoingPin);
  if (!out.ok) return { ok: false, error: `Outgoing: ${out.error}`, code: "PIN" };
  const inc = await verifyStaffPinForProperty(input.propertyId, input.incomingStaffId, input.incomingPin);
  if (!inc.ok) return { ok: false, error: `Incoming: ${inc.error}`, code: "PIN" };

  try {
    await withSqlTransaction(async (q) => {
      const cnt = await q<{ status: string; window_start: string | null; kind: string }>(
        `SELECT status, window_start::text, kind FROM v2.bar_counts
          WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
        [input.countId, input.propertyId],
      );
      const count = cnt[0];
      if (!count) throw new BarError("Bar count not found", "COUNT");
      if (count.status !== "draft") throw new BarError("This count is already submitted", "COUNT_LOCKED");
      const skus = await trackedSkus(q, input.propertyId, true);
      const lines = await q<CountLineRow>(
        `SELECT sku_id::text, sealed_cartons, full_bottles, open_tenths, counted_ml::text, opening_ml::text,
                received_ml::text, sold_ml::text, issued_ml::text, expected_ml::text, variance_ml::text,
                variance_nu::text, variance_cost_nu::text
           FROM v2.bar_count_lines WHERE property_id = $1::uuid AND count_id = $2::uuid`,
        [input.propertyId, input.countId],
      );
      const bySku = new Map(lines.map((l) => [l.sku_id, l]));
      const missing = skus.filter((s) => !bySku.has(s.id));
      if (missing.length > 0) {
        throw new BarError(
          `Count every bottle before signing. Missing: ${missing
            .slice(0, 6)
            .map((s) => s.name)
            .join(", ")}${missing.length > 6 ? ` +${missing.length - 6} more` : ""}`,
          "INCOMPLETE",
        );
      }
      const moves = await q<{ sku_id: string; kind: string; qty_delta: string }>(
        `SELECT sku_id::text, kind, sum(qty_delta)::text AS qty_delta
           FROM v2.stock_movements
          WHERE property_id = $1::uuid AND sku_id = ANY($2::uuid[])
            AND ($3::timestamptz IS NULL OR created_at > $3::timestamptz)
          GROUP BY sku_id, kind`,
        [input.propertyId, skus.map((s) => s.id), count.window_start],
      );
      let totalNu = 0;
      for (const sku of skus) {
        const line = bySku.get(sku.id)!;
        const window = expectedMlForWindow({
          onHandNow: n(sku.on_hand_qty),
          moves: moves.filter((m) => m.sku_id === sku.id).map((m) => ({ kind: m.kind, qtyDelta: n(m.qty_delta) })),
        });
        const v = varianceFor({
          countedMl: n(line.counted_ml),
          expectedMl: window.expected,
          pourMl: pourOf(sku),
          pegPriceNu: posOrNull(sku.peg_price),
          costPerBase: posOrNull(sku.cost_per_base),
          bottleMl: bottleMlOf(sku),
          bottlePriceNu: posOrNull(sku.sell_price),
        });
        totalNu += v.varianceNu;
        await q(
          `UPDATE v2.bar_count_lines SET
             opening_ml = $3, received_ml = $4, sold_ml = $5, issued_ml = $6, expected_ml = $7,
             variance_ml = $8, variance_nu = $9, variance_cost_nu = $10, updated_at = now()
           WHERE count_id = $1::uuid AND sku_id = $2::uuid`,
          [
            input.countId,
            sku.id,
            window.opening,
            window.received,
            window.sold,
            window.issued,
            window.expected,
            v.varianceMl,
            v.varianceNu,
            v.varianceCostNu,
          ],
        );
      }
      await q(
        `UPDATE v2.bar_counts SET status = 'submitted', submitted_at = now(), outgoing_staff_id = $3::uuid,
           incoming_staff_id = $4::uuid, variance_nu = $5, version = version + 1
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.countId, input.propertyId, out.staffId, inc.staffId, Math.round(totalNu * 100) / 100],
      );
    });
    ctx.audit({
      action: "bar.count.submit",
      entityType: "bar_count",
      entityId: input.countId,
      after: { outgoing: out.name, incoming: inc.name },
    });
    const count = await loadCount(input.propertyId, input.countId, canSeeLedger(ctx));
    return { ok: true, data: { count } };
  } catch (e) {
    return failure(e, "Submit bar count");
  }
});

registerCommand("bar.count.accept", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      countId: z.string().uuid(),
      idempotencyKey: idempotencyKeySchema,
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "stock.write");
  if (denied) return denied;
  try {
    const staff = staffUuid(ctx);
    const alerts = await withSqlTransaction(async (q) => {
      const cnt = await q<{ status: string; kind: string }>(
        `SELECT status, kind FROM v2.bar_counts WHERE id = $1::uuid AND property_id = $2::uuid FOR UPDATE`,
        [input.countId, input.propertyId],
      );
      if (!cnt[0]) throw new BarError("Bar count not found", "COUNT");
      if (cnt[0].status === "accepted") return [] as Array<{ name: string; pegs: number | null; nu: number; base: number }>;
      if (cnt[0].status !== "submitted") throw new BarError("Both bartenders must sign before accept", "COUNT_STATE");
      const lines = await q<CountLineRow & { name: string; base_uom: string; pour_ml: string | null; pack_size: string | null }>(
        `SELECT l.sku_id::text, l.sealed_cartons, l.full_bottles, l.open_tenths, l.counted_ml::text,
                l.opening_ml::text, l.received_ml::text, l.sold_ml::text, l.issued_ml::text, l.expected_ml::text,
                l.variance_ml::text, l.variance_nu::text, l.variance_cost_nu::text,
                s.name, s.base_uom, s.pour_ml::text, s.pack_size::text
           FROM v2.bar_count_lines l
           JOIN v2.inventory_skus s ON s.id = l.sku_id AND s.property_id = l.property_id
          WHERE l.property_id = $1::uuid AND l.count_id = $2::uuid
          ORDER BY l.sku_id
          FOR UPDATE OF s`,
        [input.propertyId, input.countId],
      );
      const flagged: Array<{ name: string; pegs: number | null; nu: number; base: number }> = [];
      for (const l of lines) {
        const gap = n(l.variance_ml);
        if (Math.abs(gap) < 1e-6) continue;
        const moved = await postMovement(q, {
          propertyId: input.propertyId,
          skuId: l.sku_id,
          kind: "count",
          reason: cnt[0].kind === "opening" ? "opening_count" : "bar_audit",
          qtyDelta: gap,
          refType: "bar_count",
          refId: input.countId,
          note: `Bar count ${input.countId.slice(0, 8)} · counted ${n(l.counted_ml)} vs expected ${n(l.expected_ml)}`,
          idempotencyKey: `bar_count:${input.countId}:${l.sku_id}`,
          staffId: staff,
        });
        await q(
          `UPDATE v2.bar_count_lines SET adjust_movement_id = $3::uuid WHERE count_id = $1::uuid AND sku_id = $2::uuid`,
          [input.countId, l.sku_id, moved.id || null],
        );
        const isMl = l.base_uom === "ml" && posOrNull(l.pack_size) != null;
        const pegs = isMl ? Math.round((gap / (posOrNull(l.pour_ml) ?? DEFAULT_PEK_ML)) * 10) / 10 : null;
        if (
          cnt[0].kind === "shift" &&
          barVarianceAlert({ varianceMl: gap, variancePegs: pegs, varianceNu: n(l.variance_nu) })
        ) {
          flagged.push({ name: l.name, pegs, nu: n(l.variance_nu), base: gap });
        }
      }
      await q(
        `UPDATE v2.bar_counts SET status = 'accepted', accepted_at = now(), accepted_by_staff_id = $3::uuid,
           version = version + 1
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.countId, input.propertyId, staff],
      );
      return flagged;
    });
    ctx.audit({
      action: "bar.count.accept",
      entityType: "bar_count",
      entityId: input.countId,
      after: { flagged: alerts.length },
    });
    const count = await loadCount(input.propertyId, input.countId, true);
    if (alerts.length > 0 && count) {
      const text = [
        `<b>Innora Bot · Bar count short</b>`,
        `Outgoing: ${count.outgoingName ?? "—"} · Incoming: ${count.incomingName ?? "—"}`,
        ...alerts
          .slice(0, 12)
          .map((a) => `• ${a.name}: ${a.pegs != null ? `${a.pegs} pegs` : `${a.base} btl`} · Nu ${Math.round(a.nu)}`),
        alerts.length > 12 ? `+${alerts.length - 12} more on the Bar Stock board` : null,
      ]
        .filter(Boolean)
        .join("\n");
      void notifyOpsAlert({
        propertyId: input.propertyId,
        kind: "bar_variance",
        text,
        payload: { countId: input.countId, flagged: alerts.length },
      }).catch((err: unknown) =>
        console.error("[bar.count.accept] variance alert failed", {
          countId: input.countId,
          err: err instanceof Error ? err.message : String(err),
        }),
      );
    }
    return { ok: true, data: { count, alerts: alerts.length } };
  } catch (e) {
    return failure(e, "Accept bar count");
  }
});

/* ── Live board, timeline, variance report (managers only) ──────────────── */

registerCommand("bar.board", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      group: z.enum(BAR_GROUPS).optional(),
      q: z.string().trim().max(80).optional(),
      includeUntracked: z.boolean().default(false),
      limit: z.number().int().min(1).max(300).default(150),
      offset: z.number().int().min(0).max(100_000).default(0),
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "stock.write");
  if (denied) return denied;
  try {
    const last = await queryParams<{ id: string; accepted_at: string }>(
      `SELECT id::text, accepted_at::text FROM v2.bar_counts
        WHERE property_id = $1::uuid AND status = 'accepted' ORDER BY accepted_at DESC LIMIT 1`,
      [input.propertyId],
    );
    const since = last[0]?.accepted_at ?? null;
    const rows = await queryParams<
      SkuRow & {
        track_bar: boolean;
        category: string;
        sold_today: string;
        sold_today_nu: string;
        sold_since: string;
        issued_since: string;
        received_since: string;
        oversold_since: string;
        last_variance_ml: string | null;
        last_variance_nu: string | null;
        total: string;
      }
    >(
      `WITH day_start AS (
         SELECT (date_trunc('day', now() AT TIME ZONE '${PROPERTY_TZ}') AT TIME ZONE '${PROPERTY_TZ}') AS t
       ),
       mv AS (
         SELECT m.sku_id,
                sum(CASE WHEN m.kind = 'sale' AND m.created_at >= (SELECT t FROM day_start) THEN -m.qty_delta ELSE 0 END) AS sold_today,
                sum(CASE WHEN m.kind = 'sale' AND ($2::timestamptz IS NULL OR m.created_at > $2::timestamptz) THEN -m.qty_delta ELSE 0 END) AS sold_since,
                sum(CASE WHEN m.kind = 'issue' AND ($2::timestamptz IS NULL OR m.created_at > $2::timestamptz) THEN -m.qty_delta ELSE 0 END) AS issued_since,
                sum(CASE WHEN m.kind IN ('receive', 'opening') AND ($2::timestamptz IS NULL OR m.created_at > $2::timestamptz) THEN m.qty_delta ELSE 0 END) AS received_since,
                count(*) FILTER (WHERE m.oversold AND ($2::timestamptz IS NULL OR m.created_at > $2::timestamptz)) AS oversold_since
           FROM v2.stock_movements m
          WHERE m.property_id = $1::uuid
            AND m.created_at >= least((SELECT t FROM day_start), coalesce($2::timestamptz, '-infinity'::timestamptz))
          GROUP BY m.sku_id
       ),
       sold_nu AS (
         SELECT upper(mi.inventory_sku_code) AS code,
                coalesce(sum(l.line_net), 0) AS sold_today_nu
           FROM v2.pos_order_lines l
           JOIN v2.pos_orders o ON o.id = l.order_id AND o.property_id = l.property_id
           JOIN v2.menu_items mi ON mi.id = l.menu_item_id AND mi.property_id = l.property_id
          WHERE l.property_id = $1::uuid
            AND o.status = 'settled'
            AND NOT l.voided
            AND coalesce(l.line_status, 'approved') = 'approved'
            AND o.settled_at >= (SELECT t FROM day_start)
            AND coalesce(mi.inventory_sku_code, '') <> ''
          GROUP BY 1
       )
       SELECT ${SKU_COLS}, s.track_bar, s.category,
              coalesce(mv.sold_today, 0)::text AS sold_today,
              coalesce(sn.sold_today_nu, 0)::text AS sold_today_nu,
              coalesce(mv.sold_since, 0)::text AS sold_since,
              coalesce(mv.issued_since, 0)::text AS issued_since,
              coalesce(mv.received_since, 0)::text AS received_since,
              coalesce(mv.oversold_since, 0)::text AS oversold_since,
              lv.variance_ml::text AS last_variance_ml,
              lv.variance_nu::text AS last_variance_nu,
              count(*) OVER ()::text AS total
         FROM v2.inventory_skus s
         LEFT JOIN mv ON mv.sku_id = s.id
         LEFT JOIN sold_nu sn ON sn.code = upper(s.code)
         LEFT JOIN v2.bar_count_lines lv ON lv.count_id = $3::uuid AND lv.sku_id = s.id
        WHERE s.property_id = $1::uuid AND s.active
          AND ($4::boolean OR s.track_bar)
          AND ($4::boolean = false OR s.track_bar OR s.category = 'bar' OR s.base_uom = 'ml')
          AND ($5::text IS NULL OR s.bar_group = $5)
          AND ($6::text IS NULL OR s.name ILIKE '%' || $6 || '%' OR s.code ILIKE '%' || $6 || '%')
        ORDER BY s.shelf_order, s.name
        LIMIT $7 OFFSET $8`,
      [
        input.propertyId,
        since,
        last[0]?.id ?? null,
        input.includeUntracked,
        input.group ?? null,
        input.q || null,
        input.limit,
        input.offset,
      ],
    );
    const open = await queryParams<{ id: string; status: string }>(
      `SELECT id::text, status FROM v2.bar_counts
        WHERE property_id = $1::uuid AND status IN ('draft', 'submitted') LIMIT 1`,
      [input.propertyId],
    );
    const items = rows.map((r) => {
      const bottleMl = bottleMlOf(r);
      const pour = pourOf(r);
      const shelf = stockDisplay({ onHand: n(r.on_hand_qty), bottleMl, caseSize: caseSizeOf(r), pourMl: pour });
      const par = n(r.par_level);
      return {
        skuId: r.id,
        code: r.code,
        name: r.name,
        barGroup: r.bar_group,
        trackBar: r.track_bar,
        shelfOrder: r.shelf_order,
        unit: bottleMl ? ("ml" as const) : ("bottle" as const),
        bottleMl,
        sizeMl: posOrNull(r.pack_size),
        caseSize: caseSizeOf(r),
        pourMl: pour,
        pegPriceNu: posOrNull(r.peg_price),
        sellPriceNu: posOrNull(r.sell_price),
        costPerBase: n(r.cost_per_base),
        onHandBase: n(r.on_hand_qty),
        shelf,
        parLevelBase: par,
        belowPar: par > 0 && n(r.on_hand_qty) < par,
        soldTodayBase: n(r.sold_today),
        soldTodayNu: n(r.sold_today_nu),
        soldSinceCountBase: n(r.sold_since),
        issuedSinceCountBase: n(r.issued_since),
        receivedSinceCountBase: n(r.received_since),
        oversoldSinceCount: n(r.oversold_since),
        lastVarianceBase: r.last_variance_ml != null ? n(r.last_variance_ml) : null,
        lastVarianceNu: r.last_variance_nu != null ? n(r.last_variance_nu) : null,
      };
    });
    return {
      ok: true,
      data: {
        items,
        total: n(rows[0]?.total),
        lastCountAt: since,
        openCount: open[0] ? { id: open[0].id, status: open[0].status } : null,
      },
    };
  } catch (e) {
    return failure(e, "Bar board");
  }
});

registerCommand("bar.sku.timeline", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      skuId: z.string().uuid(),
      limit: z.number().int().min(1).max(200).default(80),
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "stock.write");
  if (denied) return denied;
  try {
    const rows = await queryParams<{
      id: string;
      kind: string;
      reason: string | null;
      qty_delta: string;
      note: string | null;
      oversold: boolean;
      created_at: string;
      ref_type: string | null;
      ref_id: string | null;
      staff_name: string | null;
      invoice_no: string | null;
      table_label: string | null;
      for_staff_name: string | null;
      approver_name: string | null;
    }>(
      `SELECT m.id::text, m.kind, m.reason, m.qty_delta::text, m.note, m.oversold, m.created_at::text,
              m.ref_type, m.ref_id::text,
              st.display_name AS staff_name,
              o.invoice_no, o.table_label,
              fs.display_name AS for_staff_name,
              ap.display_name AS approver_name
         FROM v2.stock_movements m
         LEFT JOIN v2.staff st ON st.id = m.created_by_staff_id
         LEFT JOIN v2.pos_orders o ON m.ref_type = 'pos_order' AND o.id = m.ref_id AND o.property_id = m.property_id
         LEFT JOIN v2.bar_issues bi ON bi.movement_id = m.id
         LEFT JOIN v2.staff fs ON fs.id = bi.for_staff_id
         LEFT JOIN v2.staff ap ON ap.id = bi.approved_by_staff_id
        WHERE m.property_id = $1::uuid AND m.sku_id = $2::uuid
        ORDER BY m.created_at DESC
        LIMIT $3`,
      [input.propertyId, input.skuId, input.limit],
    );
    return {
      ok: true,
      data: {
        moves: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          reason: r.reason,
          qtyBase: n(r.qty_delta),
          note: r.note ?? "",
          oversold: r.oversold,
          at: r.created_at,
          refType: r.ref_type,
          refId: r.ref_id,
          by: r.staff_name,
          billNo: r.invoice_no,
          tableLabel: r.table_label,
          forStaff: r.for_staff_name,
          approvedBy: r.approver_name,
        })),
      },
    };
  } catch (e) {
    return failure(e, "Bar timeline");
  }
});

registerCommand("bar.variance.report", async (raw, ctx) => {
  const input = z
    .object({
      propertyId: z.string().uuid(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .strict()
    .parse(raw);
  const denied = gate(ctx, input.propertyId, "stock.write");
  if (denied) return denied;
  if (input.from > input.to) return { ok: false, error: "From date is after To date", code: "RANGE" };
  try {
    const range = [input.propertyId, input.from, input.to] as const;
    const shifts = await queryParams<{
      id: string;
      kind: string;
      accepted_at: string;
      variance_nu: string | null;
      outgoing: string | null;
      incoming: string | null;
      short_lines: string;
    }>(
      `SELECT c.id::text, c.kind, c.accepted_at::text, c.variance_nu::text,
              so.display_name AS outgoing, si.display_name AS incoming,
              (SELECT count(*) FROM v2.bar_count_lines l WHERE l.count_id = c.id AND l.variance_ml < 0)::text AS short_lines
         FROM v2.bar_counts c
         LEFT JOIN v2.staff so ON so.id = c.outgoing_staff_id
         LEFT JOIN v2.staff si ON si.id = c.incoming_staff_id
        WHERE c.property_id = $1::uuid AND c.status = 'accepted' AND c.kind = 'shift'
          AND c.accepted_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
          AND c.accepted_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}')
        ORDER BY c.accepted_at DESC`,
      [...range],
    );
    const bottles = await queryParams<{
      sku_id: string;
      name: string;
      base_uom: string;
      pack_size: string | null;
      pour_ml: string | null;
      variance_ml: string;
      variance_nu: string;
      counts: string;
    }>(
      `SELECT s.id::text AS sku_id, s.name, s.base_uom, s.pack_size::text, s.pour_ml::text,
              sum(l.variance_ml)::text AS variance_ml, sum(l.variance_nu)::text AS variance_nu,
              count(*)::text AS counts
         FROM v2.bar_count_lines l
         JOIN v2.bar_counts c ON c.id = l.count_id AND c.property_id = l.property_id
         JOIN v2.inventory_skus s ON s.id = l.sku_id
        WHERE l.property_id = $1::uuid AND c.status = 'accepted' AND c.kind = 'shift'
          AND c.accepted_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
          AND c.accepted_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}')
        GROUP BY s.id, s.name, s.base_uom, s.pack_size, s.pour_ml
        ORDER BY sum(l.variance_nu) ASC
        LIMIT 50`,
      [...range],
    );
    const bartenders = await queryParams<{ name: string; variance_nu: string; shifts: string }>(
      `SELECT st.display_name AS name, sum(c.variance_nu)::text AS variance_nu, count(*)::text AS shifts
         FROM v2.bar_counts c
         JOIN v2.staff st ON st.id = c.outgoing_staff_id
        WHERE c.property_id = $1::uuid AND c.status = 'accepted' AND c.kind = 'shift'
          AND c.accepted_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
          AND c.accepted_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}')
        GROUP BY st.display_name
        ORDER BY sum(c.variance_nu) ASC`,
      [...range],
    );
    const issues = await queryParams<{ reason: string; qty: string; nu: string; n: string }>(
      `SELECT bi.reason, sum(bi.qty_ml)::text AS qty, sum(bi.qty_ml * s.cost_per_base)::text AS nu, count(*)::text AS n
         FROM v2.bar_issues bi
         JOIN v2.inventory_skus s ON s.id = bi.sku_id
        WHERE bi.property_id = $1::uuid
          AND bi.created_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
          AND bi.created_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}')
        GROUP BY bi.reason
        ORDER BY sum(bi.qty_ml * s.cost_per_base) DESC`,
      [...range],
    );
    const pour = await queryParams<{ used_cost: string; revenue: string }>(
      `SELECT
         (SELECT coalesce(sum(-m.qty_delta * s.cost_per_base), 0)
            FROM v2.stock_movements m
            JOIN v2.inventory_skus s ON s.id = m.sku_id
           WHERE m.property_id = $1::uuid AND s.track_bar
             AND m.kind IN ('sale', 'issue', 'count', 'adjust', 'waste')
             AND m.created_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
             AND m.created_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}'))::text AS used_cost,
         (SELECT coalesce(sum(l.line_net), 0)
            FROM v2.pos_order_lines l
            JOIN v2.pos_orders o ON o.id = l.order_id AND o.property_id = l.property_id
            JOIN v2.menu_items mi ON mi.id = l.menu_item_id AND mi.property_id = l.property_id
            JOIN v2.inventory_skus s ON s.property_id = mi.property_id AND upper(s.code) = upper(mi.inventory_sku_code)
           WHERE l.property_id = $1::uuid AND o.status = 'settled' AND s.track_bar
             AND NOT l.voided AND coalesce(l.line_status, 'approved') = 'approved'
             AND o.settled_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
             AND o.settled_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}'))::text AS revenue`,
      [...range],
    );
    const voids = await queryParams<{ n: string; nu: string }>(
      `SELECT count(*)::text AS n, coalesce(sum(l.line_net), 0)::text AS nu
         FROM v2.pos_order_lines l
        WHERE l.property_id = $1::uuid AND l.station = 'bar' AND l.fired_qty > 0
          AND (l.voided OR l.line_status IN ('voided', 'cancelled'))
          AND l.created_at >= (($2::date)::timestamp AT TIME ZONE '${PROPERTY_TZ}')
          AND l.created_at < ((($3::date + 1))::timestamp AT TIME ZONE '${PROPERTY_TZ}')`,
      [...range],
    );
    const usedCost = n(pour[0]?.used_cost);
    const revenue = n(pour[0]?.revenue);
    return {
      ok: true,
      data: {
        from: input.from,
        to: input.to,
        shifts: shifts.map((s) => ({
          countId: s.id,
          acceptedAt: s.accepted_at,
          varianceNu: n(s.variance_nu),
          outgoing: s.outgoing,
          incoming: s.incoming,
          shortLines: n(s.short_lines),
        })),
        bottles: bottles.map((b) => {
          const isMl = b.base_uom === "ml" && posOrNull(b.pack_size) != null;
          const base = n(b.variance_ml);
          return {
            skuId: b.sku_id,
            name: b.name,
            varianceBase: base,
            variancePegs: isMl ? Math.round((base / (posOrNull(b.pour_ml) ?? DEFAULT_PEK_ML)) * 10) / 10 : null,
            unit: isMl ? ("ml" as const) : ("bottle" as const),
            varianceNu: n(b.variance_nu),
            counts: n(b.counts),
          };
        }),
        bartenders: bartenders.map((b) => ({ name: b.name, varianceNu: n(b.variance_nu), shifts: n(b.shifts) })),
        issues: issues.map((i) => ({ reason: i.reason, qtyBase: n(i.qty), costNu: n(i.nu), count: n(i.n) })),
        pourCost: {
          usedCostNu: Math.round(usedCost * 100) / 100,
          revenueNu: Math.round(revenue * 100) / 100,
          pct: revenue > 0 ? Math.round((usedCost / revenue) * 1000) / 10 : null,
        },
        barVoidsAfterFire: { count: n(voids[0]?.n), nu: n(voids[0]?.nu) },
      },
    };
  } catch (e) {
    return failure(e, "Bar variance report");
  }
});

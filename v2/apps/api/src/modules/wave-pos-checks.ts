/**
 * Multi-device live open checks for the Restaurant Command Till (/pos).
 * Strictly scoped by propertyId. Falls back to in-memory map when Postgres is unavailable.
 */
import { queryParams, requireDb, withSqlTransaction } from "@hos-v2/db";
import { permission } from "@hos-v2/domain";
import { z } from "zod";
import { assertPermission, assertProperty } from "../platform/command.js";
import { registerCommand } from "./registry.js";

const lineSchema = z.object({
  id: z.string().min(1).max(120),
  menuItemId: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  qty: z.number().int().min(1).max(999),
  priceNu: z.number().min(0),
  note: z.string().max(400).default(""),
  station: z.enum(["kitchen", "bar"]).default("kitchen"),
  lineStatus: z.enum(["pending", "approved", "rejected"]).default("approved"),
  firedQty: z.number().int().min(0).default(0),
  deliveredQty: z.number().int().min(0).default(0),
});

const checkSchema = z.object({
  id: z.string().min(1).max(120),
  propertyId: z.string().uuid(),
  tableId: z.string().nullable().default(null),
  tableName: z.string().max(80).default(""),
  channel: z.enum(["dine-in", "takeaway", "delivery", "pickup"]).default("dine-in"),
  status: z.enum(["open", "settled", "cancelled"]).default("open"),
  covers: z.number().int().min(1).max(200).default(1),
  servicePct: z.number().min(0).max(50).default(10),
  deliveryNu: z.number().min(0).default(0),
  deliveryOnBill: z.boolean().default(false),
  guestPhone: z.string().max(60).default(""),
  expectedVersion: z.number().int().min(1).optional(),
  createdAt: z.string().optional(),
  lines: z.array(lineSchema).default([]),
});

type CheckLine = z.infer<typeof lineSchema>;
type CheckRecord = Omit<z.infer<typeof checkSchema>, "createdAt" | "expectedVersion"> & {
  version: number;
  createdAt: string;
  updatedAt: string;
  pendingCount: number;
};

const memChecks = new Map<string, CheckRecord>();

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}

registerCommand("pos.checks.list", async (raw, ctx) => {
  const input = z.object({ propertyId: z.string().uuid() }).parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "view")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  if (requireDb().ok) {
    try {
      const checks = await queryParams<{
        id: string;
        property_id: string;
        table_id: string | null;
        table_name: string;
        channel: string;
        status: string;
        covers: number;
        service_pct: string | number;
        delivery_nu: string | number;
        delivery_on_bill: boolean;
        guest_phone: string;
        version?: number;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT * FROM v2.pos_open_checks
         WHERE property_id = $1::uuid AND status = 'open'
         ORDER BY created_at ASC`,
        [input.propertyId],
      );
      const lines = await queryParams<{
        id: string;
        check_id: string;
        menu_item_id: string;
        name: string;
        qty: number;
        price_nu: string | number;
        note: string;
        station: string;
        line_status: string;
        fired_qty: number;
        delivered_qty: number;
      }>(
        `SELECT * FROM v2.pos_check_lines WHERE property_id = $1::uuid ORDER BY created_at ASC`,
        [input.propertyId],
      );
      const byCheck = new Map<string, CheckLine[]>();
      for (const l of lines) {
        const list = byCheck.get(l.check_id) ?? [];
        list.push({
          id: l.id,
          menuItemId: l.menu_item_id,
          name: l.name,
          qty: Number(l.qty) || 1,
          priceNu: Number(l.price_nu) || 0,
          note: l.note || "",
          station: l.station === "bar" ? "bar" : "kitchen",
          lineStatus:
            l.line_status === "pending" || l.line_status === "rejected" ? l.line_status : "approved",
          firedQty: Number(l.fired_qty) || 0,
          deliveredQty: Number(l.delivered_qty) || 0,
        });
        byCheck.set(l.check_id, list);
      }
      const mapped = checks.map((c) => {
        const cLines = byCheck.get(c.id) ?? [];
        return {
          id: c.id,
          tableId: c.table_id,
          tableName: c.table_name || "",
          channel: c.channel as CheckRecord["channel"],
          status: c.status,
          covers: Number(c.covers) || 1,
          servicePct: Number(c.service_pct) || 0,
          deliveryNu: Number(c.delivery_nu) || 0,
          deliveryOnBill: Boolean(c.delivery_on_bill),
          guestPhone: c.guest_phone || "",
          version: Number(c.version) || 1,
          createdAt: c.created_at,
          pendingCount: cLines.filter((l) => l.lineStatus === "pending").length,
          lines: cLines,
        };
      });
      return { ok: true, data: { checks: mapped, source: "db" } };
    } catch {
      /* table may not be migrated yet — fall back to memory */
    }
  }

  const list = [...memChecks.values()]
    .filter((c) => c.propertyId === input.propertyId && c.status === "open")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { ok: true, data: { checks: list, source: "memory" } };
});

registerCommand("pos.checks.upsert", async (raw, ctx) => {
  const input = checkSchema.parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const now = new Date().toISOString();
  let resolvedLines = input.lines;

  if (requireDb().ok && isUuid(input.id)) {
    const uuidMenuIds = [...new Set(input.lines.map((l) => l.menuItemId).filter(isUuid))];
    if (uuidMenuIds.length > 0) {
      const priceRows = await queryParams<{ id: string; net_price: string | number }>(
        `SELECT id::text AS id, net_price FROM v2.menu_items
         WHERE property_id = $1::uuid AND id = ANY($2::uuid[])`,
        [input.propertyId, uuidMenuIds],
      );
      const priceById = new Map(priceRows.map((r) => [r.id, Number(r.net_price) || 0]));
      resolvedLines = input.lines.map((l) =>
        priceById.has(l.menuItemId) ? { ...l, priceNu: priceById.get(l.menuItemId)! } : l,
      );
    }
  }

  const { expectedVersion, ...checkInput } = input;
  const record: CheckRecord = {
    ...checkInput,
    lines: resolvedLines,
    version: (expectedVersion ?? 0) + 1,
    createdAt: input.createdAt || now,
    updatedAt: now,
    pendingCount: resolvedLines.filter((l) => l.lineStatus === "pending").length,
  };

  if (requireDb().ok && isUuid(input.id)) {
    try {
      const savedVersion = await withSqlTransaction(async (tx) => {
        const upserted = await tx<{ version: number }>(
          `INSERT INTO v2.pos_open_checks
             (id, property_id, table_id, table_name, channel, status, covers,
              service_pct, delivery_nu, delivery_on_bill, guest_phone, version, created_at, updated_at)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, $12::timestamptz, now())
           ON CONFLICT (id) DO UPDATE SET
             table_id = EXCLUDED.table_id,
             table_name = EXCLUDED.table_name,
             channel = EXCLUDED.channel,
             status = EXCLUDED.status,
             covers = EXCLUDED.covers,
             service_pct = EXCLUDED.service_pct,
             delivery_nu = EXCLUDED.delivery_nu,
             delivery_on_bill = EXCLUDED.delivery_on_bill,
             guest_phone = EXCLUDED.guest_phone,
             version = COALESCE(v2.pos_open_checks.version, 1) + 1,
             updated_at = now()
           WHERE v2.pos_open_checks.property_id = EXCLUDED.property_id
             AND ($13::integer IS NULL OR COALESCE(v2.pos_open_checks.version, 1) = $13::integer)
           RETURNING version`,
          [
            input.id,
            input.propertyId,
            input.tableId,
            input.tableName,
            input.channel,
            input.status,
            input.covers,
            input.servicePct,
            input.deliveryNu,
            input.deliveryOnBill,
            input.guestPhone,
            record.createdAt,
            expectedVersion ?? null,
          ],
        );
        if (upserted.length === 0) return null;
        await tx(
          `DELETE FROM v2.pos_check_lines WHERE check_id = $1::uuid AND property_id = $2::uuid`,
          [input.id, input.propertyId],
        );
        for (const l of resolvedLines) {
          await tx(
            `INSERT INTO v2.pos_check_lines
               (id, check_id, property_id, menu_item_id, name, qty, price_nu,
                note, station, line_status, fired_qty, delivered_qty)
             VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
              `${input.id}:${l.id}`,
              input.id,
              input.propertyId,
              l.menuItemId,
              l.name,
              l.qty,
              l.priceNu,
              l.note,
              l.station,
              l.lineStatus,
              l.firedQty,
              l.deliveredQty,
            ],
          );
        }
        return Number(upserted[0]?.version) || record.version;
      });
      if (savedVersion === null) {
        return {
          ok: false,
          error: "Check was updated on another device or belongs to another property — refresh and retry",
          code: "CHECK_VERSION_CONFLICT",
        };
      }
      record.version = savedVersion;
      memChecks.set(record.id, record);
      return { ok: true, data: { check: record, source: "db" } };
    } catch (e) {
      console.error("[pos.checks.upsert] db error", e);
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Failed to save open check",
        code: "POS_CHECK_DB",
      };
    }
  }

  memChecks.set(record.id, record);
  return { ok: true, data: { check: record, source: "memory" } };
});

registerCommand("pos.checks.close", async (raw, ctx) => {
  const input = z
    .object({
      id: z.string().min(1).max(120),
      propertyId: z.string().uuid(),
      status: z.enum(["settled", "cancelled"]).default("settled"),
    })
    .parse(raw);
  const denied = assertPermission(ctx.actor, permission("pos", "write")) ?? assertProperty(ctx.actor, input.propertyId);
  if (denied) return denied;

  const existing = memChecks.get(input.id);
  if (existing && existing.propertyId === input.propertyId) {
    existing.status = input.status;
    existing.updatedAt = new Date().toISOString();
    memChecks.set(input.id, existing);
  }

  if (requireDb().ok && isUuid(input.id)) {
    try {
      await queryParams(
        `UPDATE v2.pos_open_checks SET status = $3, updated_at = now()
         WHERE id = $1::uuid AND property_id = $2::uuid`,
        [input.id, input.propertyId, input.status],
      );
    } catch (e) {
      console.error("[pos.checks.close] db error", e);
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Failed to close open check",
        code: "POS_CHECK_DB",
      };
    }
  }

  return { ok: true, data: { closed: true } };
});

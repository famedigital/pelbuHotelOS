/**
 * Night-audit pack: run the ten daily reports for one business date.
 * After the day closes the pack is frozen next to the snapshot and never rewritten.
 */
import { createHash } from "node:crypto";
import { queryParams } from "@hos-v2/db";
import {
  NIGHT_AUDIT_PACK_IDS,
  compareRange,
  type ReportPayload,
} from "@hos-v2/domain/reports";
import { capRows, getReport, totalsRow } from "./engine.js";
import "./defs-fo.js";
import "./defs-ops.js";
import "./defs-night.js";

export type NightAuditPack = {
  businessDate: string;
  sealed: boolean;
  snapshotId: string | null;
  rowHash: string | null;
  reports: ReportPayload[];
};

type PropertyHeader = { id: string; name: string; tpn: string | null };

async function payloadFor(
  id: string,
  propertyId: string,
  date: string,
  property: PropertyHeader,
): Promise<ReportPayload> {
  const def = getReport(id);
  if (!def) throw new Error(`Night audit pack report missing: ${id}`);
  const range = def.meta.rangeKind === "as_of" ? { from: date, to: date } : { from: date, to: date };
  const current = await def.run({ propertyId, range, filters: {} });
  const cmpRange = def.meta.compare ? compareRange(range, "prior") : null;
  const cmp = cmpRange ? await def.run({ propertyId, range: cmpRange, filters: {} }) : null;
  const cmpByKey = new Map((cmp?.kpis ?? []).map((k) => [k.key, k.value]));
  const { rows, truncated } = capRows(current.rows);
  return {
    meta: def.meta,
    range,
    compareRange: cmpRange,
    rows,
    totals: totalsRow(def.meta.columns, rows),
    kpis: current.kpis.map((k) => ({
      ...k,
      compareValue: cmpRange ? (cmpByKey.get(k.key) ?? null) : undefined,
    })),
    chart: current.chart ?? null,
    notes: [
      ...(current.notes ?? []),
      ...(truncated ? ["Showing the first rows only; narrow the period to see everything."] : []),
    ],
    truncated,
    generatedAt: new Date().toISOString(),
    property,
  };
}

export async function buildNightAuditPack(
  propertyId: string,
  date: string,
  property: PropertyHeader,
): Promise<ReportPayload[]> {
  const reports: ReportPayload[] = [];
  for (const id of NIGHT_AUDIT_PACK_IDS) {
    reports.push(await payloadFor(id, propertyId, date, property));
  }
  return reports;
}

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export async function readStoredPack(propertyId: string, date: string): Promise<NightAuditPack | null> {
  const rows = await queryParams<{
    snapshot_id: string;
    payload: NightAuditPack | string;
    row_hash: string;
  }>(
    `SELECT snapshot_id::text AS snapshot_id, payload, row_hash
     FROM v2.night_audit_packs
     WHERE property_id = $1::uuid AND business_date = $2::date`,
    [propertyId, date],
  );
  const row = rows[0];
  if (!row) return null;
  const payload = typeof row.payload === "string" ? (JSON.parse(row.payload) as NightAuditPack) : row.payload;
  return { ...payload, sealed: true, snapshotId: row.snapshot_id, rowHash: row.row_hash };
}

/** Freeze the pack for a closed day. A second call returns the stored pack. */
export async function sealNightAuditPack(input: {
  propertyId: string;
  businessDate: string;
  snapshotId: string;
  property: PropertyHeader;
}): Promise<{ ok: true; stored: boolean } | { ok: false; error: string }> {
  const existing = await readStoredPack(input.propertyId, input.businessDate);
  if (existing) return { ok: true, stored: false };
  const reports = await buildNightAuditPack(input.propertyId, input.businessDate, input.property);
  const body: NightAuditPack = {
    businessDate: input.businessDate,
    sealed: true,
    snapshotId: input.snapshotId,
    rowHash: null,
    reports,
  };
  const rowHash = hashPayload(body);
  body.rowHash = rowHash;
  try {
    await queryParams(
      `INSERT INTO v2.night_audit_packs (property_id, business_date, snapshot_id, payload, row_hash)
       VALUES ($1::uuid, $2::date, $3::uuid, $4::jsonb, $5)
       ON CONFLICT (property_id, business_date) DO NOTHING`,
      [input.propertyId, input.businessDate, input.snapshotId, JSON.stringify(body), rowHash],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
  return { ok: true, stored: true };
}

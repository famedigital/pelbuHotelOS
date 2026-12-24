/**
 * Reports Hub API.
 *   GET /v1/reports          → catalogue the signed-in role may open + property business date
 *   GET /v1/reports/:id      → one report payload (rows, totals, KPIs with comparison, chart, notes)
 * property_id always comes from the verified desk token; never from the query string.
 */
import type { FastifyInstance } from "fastify";
import { queryParams, requireDb } from "@hos-v2/db";
import {
  compareRange,
  daysInclusive,
  isIsoDate,
  reportTierAllowed,
  type ReportCatalogEntry,
  type ReportPayload,
} from "@hos-v2/domain/reports";
import { z } from "zod";
import { bearerToken, verifyDeskToken, type DeskTokenClaims } from "../../platform/desk-token.js";
import { capRows, getReport, listReports, totalsRow } from "./engine.js";
import "./defs-fo.js";
import "./defs-ops.js";
import "./defs-night.js";
import { buildNightAuditPack, readStoredPack } from "./pack.js";

const MAX_RANGE_DAYS = 731;

const querySchema = z.object({
  from: z.string().refine(isIsoDate, "from must be YYYY-MM-DD").optional(),
  to: z.string().refine(isIsoDate, "to must be YYYY-MM-DD").optional(),
  compare: z.enum(["none", "prior", "ly"]).default("none"),
});

type Guard =
  | { ok: true; session: DeskTokenClaims }
  | { ok: false; code: 401 | 403 | 503; error: string };

function guard(req: { headers: { authorization?: string } }): Guard {
  if (!requireDb().ok) return { ok: false, code: 503, error: "DATABASE_REQUIRED" };
  const token = bearerToken(req.headers.authorization);
  const session = token ? verifyDeskToken(token) : null;
  if (!session) return { ok: false, code: 401, error: "Sign in required" };
  if (!z.string().uuid().safeParse(session.propertyId).success) {
    return { ok: false, code: 403, error: "Property scope required" };
  }
  return { ok: true, session };
}

async function propertyHeader(propertyId: string) {
  const rows = await queryParams<{ name: string; tpn: string | null; business_date: string }>(
    `SELECT name, tpn, current_business_date::text AS business_date
     FROM v2.properties WHERE id = $1::uuid`,
    [propertyId],
  );
  return rows[0] ?? null;
}

export async function registerReportsRoutes(app: FastifyInstance) {
  app.get("/v1/reports", async (req, reply) => {
    const g = guard(req);
    if (!g.ok) return reply.code(g.code).send({ ok: false, error: g.error });
    const viewer = { role: g.session.role, deskRole: g.session.deskRole };
    try {
      const prop = await propertyHeader(g.session.propertyId);
      if (!prop) return reply.code(404).send({ ok: false, error: "Property not found" });
      const reports: ReportCatalogEntry[] = listReports()
        .filter((d) => reportTierAllowed(viewer, d.meta.tier))
        .map(({ meta }) => ({
          id: meta.id,
          title: meta.title,
          description: meta.description,
          category: meta.category,
          tier: meta.tier,
          rangeKind: meta.rangeKind,
          compare: meta.compare,
          filters: meta.filters,
        }));
      return {
        ok: true,
        property: { id: g.session.propertyId, name: prop.name, tpn: prop.tpn },
        businessDate: prop.business_date,
        reports,
      };
    } catch (err) {
      req.log.error({ err, propertyId: g.session.propertyId }, "reports catalogue failed");
      return reply.code(500).send({ ok: false, error: "REPORTS_CATALOGUE_FAILED" });
    }
  });

  app.get("/v1/reports/night-pack", async (req, reply) => {
    const g = guard(req);
    if (!g.ok) return reply.code(g.code).send({ ok: false, error: g.error });
    if (!reportTierAllowed({ role: g.session.role, deskRole: g.session.deskRole }, "daily")) {
      return reply.code(403).send({ ok: false, error: "Your role cannot open the night audit pack" });
    }
    const parsed = z
      .object({ date: z.string().refine(isIsoDate, "date must be YYYY-MM-DD").optional() })
      .safeParse(req.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? "Bad query" });
    }
    const propertyId = g.session.propertyId;
    try {
      const prop = await propertyHeader(propertyId);
      if (!prop) return reply.code(404).send({ ok: false, error: "Property not found" });
      const date = parsed.data.date ?? prop.business_date;
      const stored = await readStoredPack(propertyId, date);
      if (stored) return { ok: true, pack: stored };
      const reports = await buildNightAuditPack(propertyId, date, {
        id: propertyId,
        name: prop.name,
        tpn: prop.tpn,
      });
      return {
        ok: true,
        pack: { businessDate: date, sealed: false, snapshotId: null, rowHash: null, reports },
      };
    } catch (err) {
      req.log.error({ err, propertyId }, "night audit pack failed");
      return reply.code(500).send({ ok: false, error: "NIGHT_PACK_FAILED" });
    }
  });

  app.get("/v1/reports/:id", async (req, reply) => {
    const g = guard(req);
    if (!g.ok) return reply.code(g.code).send({ ok: false, error: g.error });
    const { id } = req.params as { id: string };
    const def = getReport(id);
    if (!def) return reply.code(404).send({ ok: false, error: `Unknown report ${id}` });
    if (!reportTierAllowed({ role: g.session.role, deskRole: g.session.deskRole }, def.meta.tier)) {
      return reply.code(403).send({ ok: false, error: "Your role cannot open this report" });
    }
    const parsed = querySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? "Bad query" });
    }
    const q = parsed.data;
    const rawQuery = (req.query ?? {}) as Record<string, unknown>;
    const filters: Record<string, string> = {};
    for (const f of def.meta.filters ?? []) {
      const v = rawQuery[f.key];
      if (v === undefined || v === "") continue;
      if (typeof v !== "string" || !f.options.some((o) => o.value === v)) {
        return reply.code(400).send({ ok: false, error: `Invalid ${f.label.toLowerCase()} filter` });
      }
      filters[f.key] = v;
    }
    const propertyId = g.session.propertyId;
    try {
      const prop = await propertyHeader(propertyId);
      if (!prop) return reply.code(404).send({ ok: false, error: "Property not found" });
      const to = q.to ?? prop.business_date;
      const from = def.meta.rangeKind === "as_of" ? to : (q.from ?? `${to.slice(0, 7)}-01`);
      if (from > to) return reply.code(400).send({ ok: false, error: "from is after to" });
      const range = { from, to };
      if (daysInclusive(range) > MAX_RANGE_DAYS) {
        return reply.code(400).send({ ok: false, error: `Range is limited to ${MAX_RANGE_DAYS} days` });
      }
      const current = await def.run({ propertyId, range, filters });
      const cmpRange = def.meta.compare ? compareRange(range, q.compare) : null;
      const cmp = cmpRange ? await def.run({ propertyId, range: cmpRange, filters }) : null;
      const cmpByKey = new Map((cmp?.kpis ?? []).map((k) => [k.key, k.value]));

      const { rows, truncated } = capRows(current.rows);
      const payload: ReportPayload = {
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
        property: { id: propertyId, name: prop.name, tpn: prop.tpn },
      };
      return { ok: true, report: payload };
    } catch (err) {
      req.log.error({ err, reportId: id, propertyId }, "report run failed");
      return reply.code(500).send({ ok: false, error: "REPORT_FAILED" });
    }
  });
}

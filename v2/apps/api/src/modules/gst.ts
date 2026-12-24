/**
 * Bhutan DRC GST filing / remittance / bank-match (COPY from GoKora POS).
 * Property-scoped; folio output GST + procurement input GST.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { queryRaw, requireDb } from "@hos-v2/db";
import {
  autoMatchBankLines,
  buildGstWorkbook,
  computeNetPayable,
  fyMonths,
  fyStartYearForYm,
  periodBounds,
  roundNu,
  scoreboardFromMatches,
  sheetToCsv,
  sumFolioOutput,
  sumProcurementInput,
  thimphuYm,
  type GstCorrection,
  type GstFilingStatus,
  type GstMatchStatus,
  type GstRemarkCode,
} from "@hos-v2/domain";
import { bearerToken, verifyDeskToken } from "../platform/desk-token.js";

function assertDb() {
  const gate = requireDb();
  if (!gate.ok) {
    throw Object.assign(new Error("DATABASE_REQUIRED"), { statusCode: 503 });
  }
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function num(v: unknown): number {
  return Number(v) || 0;
}

type DeskClaims = NonNullable<ReturnType<typeof verifyDeskToken>>;

function requireDesk(req: { headers: { authorization?: string } }, reply: {
  code: (n: number) => { send: (b: unknown) => unknown };
}): DeskClaims | null {
  const claims = verifyDeskToken(bearerToken(req.headers.authorization));
  if (!claims) {
    reply.code(401).send({ ok: false, error: "Desk session required" });
    return null;
  }
  if (claims.role === "hotel_desk") {
    reply.code(403).send({ ok: false, error: "Staff PIN unlock required for GST" });
    return null;
  }
  if (!["staff", "owner", "super_admin"].includes(claims.role)) {
    reply.code(403).send({ ok: false, error: "Staff or owner role required" });
    return null;
  }
  return claims;
}

function assertPropertyAccess(claims: DeskClaims, propertyId: string): boolean {
  if (claims.role === "owner" && claims.organizationId) {
    return true; // org check done in SQL join below when needed
  }
  return claims.propertyId === propertyId;
}

async function loadProperty(propertyId: string): Promise<{
  id: string;
  slug: string;
  name: string;
  organization_id: string;
  gst_enabled: boolean;
} | null> {
  const rows = (await queryRaw(
    `SELECT id::text, slug, name, organization_id::text, gst_enabled
     FROM v2.properties WHERE id = ${sqlLiteral(propertyId)}::uuid LIMIT 1`,
  )) as Array<{
    id: string;
    slug: string;
    name: string;
    organization_id: string;
    gst_enabled: boolean;
  }>;
  return rows?.[0] ?? null;
}

async function assertOwnerOrg(
  claims: DeskClaims,
  propertyId: string,
): Promise<{ ok: true; property: NonNullable<Awaited<ReturnType<typeof loadProperty>>> } | { ok: false; error: string; status: number }> {
  const property = await loadProperty(propertyId);
  if (!property) return { ok: false, error: "Property not found", status: 404 };
  if (claims.role === "super_admin") {
    return { ok: true, property };
  }
  if (claims.role === "owner") {
    if (!claims.organizationId || claims.organizationId !== property.organization_id) {
      return { ok: false, error: "Hotel is outside your organization", status: 403 };
    }
  } else if (claims.propertyId !== propertyId) {
    return { ok: false, error: "Property mismatch", status: 403 };
  }
  return { ok: true, property };
}

async function liveBooks(propertyId: string, ym: string, gstRegistered: boolean) {
  const { fromDay, toDay } = periodBounds(ym);

  const folioLines = (await queryRaw(
    `SELECT
       coalesce(net_amount, 0)::float8 AS net_amount,
       coalesce(sc_amount, 0)::float8 AS sc_amount,
       coalesce(gst_amount, 0)::float8 AS gst_amount,
       coalesce(total_amount, 0)::float8 AS total_amount,
       id::text, description, kind, created_at::text
     FROM v2.folio_lines
     WHERE property_id = ${sqlLiteral(propertyId)}::uuid
       AND created_at::date >= ${sqlLiteral(fromDay)}::date
       AND created_at::date <= ${sqlLiteral(toDay)}::date
     ORDER BY created_at`,
  )) as Array<{
    net_amount: number;
    sc_amount: number;
    gst_amount: number;
    total_amount: number;
    id: string;
    description: string;
    kind: string;
    created_at: string;
  }>;

  const bills = (await queryRaw(
    `SELECT
       id::text, bill_no, bill_date::text, supplier_name, payment_mode,
       coalesce(taxable_btn, 0)::float8 AS taxable_btn,
       coalesce(gst_btn, 0)::float8 AS gst_btn,
       coalesce(non_taxable_btn, 0)::float8 AS non_taxable_btn,
       coalesce(grand_total_btn, 0)::float8 AS grand_total_btn
     FROM v2.procurement_bills
     WHERE property_id = ${sqlLiteral(propertyId)}::uuid
       AND status = 'posted' AND voided_at IS NULL
       AND bill_date >= ${sqlLiteral(fromDay)}::date
       AND bill_date <= ${sqlLiteral(toDay)}::date
     ORDER BY bill_date`,
  )) as Array<{
    id: string;
    bill_no: string;
    bill_date: string;
    supplier_name: string;
    payment_mode: string;
    taxable_btn: number;
    gst_btn: number;
    non_taxable_btn: number;
    grand_total_btn: number;
  }>;

  const remits = (await queryRaw(
    `SELECT id::text, amount_btn::float8 AS amount_btn, paid_on::text, rrno, reference, note
     FROM v2.gst_remittances
     WHERE property_id = ${sqlLiteral(propertyId)}::uuid
       AND period_ym = ${sqlLiteral(ym)}
     ORDER BY paid_on`,
  )) as Array<{
    id: string;
    amount_btn: number;
    paid_on: string;
    rrno: string | null;
    reference: string | null;
    note: string | null;
  }>;

  const bankLines = (await queryRaw(
    `SELECT
       id::text, txn_date::text, description,
       coalesce(debit_btn, 0)::float8 AS debit_btn,
       coalesce(credit_btn, 0)::float8 AS credit_btn,
       coalesce(gst_match_status, 'unmatched') AS gst_match_status,
       coalesce(gst_match_ref, '') AS gst_match_ref,
       coalesce(gst_remark_code, '') AS gst_remark_code,
       coalesce(gst_remark_note, '') AS gst_remark_note
     FROM v2.bank_statement_lines
     WHERE property_id = ${sqlLiteral(propertyId)}::uuid
       AND txn_date >= ${sqlLiteral(fromDay)}::date
       AND txn_date <= ${sqlLiteral(toDay)}::date
     ORDER BY txn_date, id`,
  )) as Array<{
    id: string;
    txn_date: string;
    description: string;
    debit_btn: number;
    credit_btn: number;
    gst_match_status: string;
    gst_match_ref: string;
    gst_remark_code: string;
    gst_remark_note: string;
  }>;

  const out = sumFolioOutput({
    gstRegistered,
    lines: (folioLines ?? []).map((l) => ({
      netAmount: num(l.net_amount),
      scAmount: num(l.sc_amount),
      gstAmount: num(l.gst_amount),
      totalAmount: num(l.total_amount),
    })),
  });

  const inn = sumProcurementInput({
    gstRegistered,
    bills: (bills ?? []).map((b) => ({
      taxableBtn: num(b.taxable_btn),
      gstBtn: num(b.gst_btn),
      nonTaxableBtn: num(b.non_taxable_btn),
      grandTotalBtn: num(b.grand_total_btn),
    })),
  });

  const remittedNu = roundNu(
    (remits ?? []).reduce((s, r) => s + num(r.amount_btn), 0),
  );

  const outputRows = (folioLines ?? [])
    .filter((l) => Math.abs(num(l.gst_amount)) >= 0.005)
    .map((l) => ({
      id: l.id,
      day: String(l.created_at).slice(0, 10),
      ref: l.kind,
      description: l.description,
      salesNu: roundNu(num(l.net_amount) + num(l.sc_amount)),
      gstNu: roundNu(num(l.gst_amount)),
    }));

  const inputRows = (bills ?? []).map((b) => ({
    id: b.id,
    day: b.bill_date,
    ref: b.bill_no,
    supplier: b.supplier_name,
    purchaseNu: roundNu(num(b.taxable_btn)),
    gstNu: roundNu(num(b.gst_btn)),
    totalNu: roundNu(num(b.grand_total_btn)),
  }));

  return {
    fromDay,
    toDay,
    ...out,
    ...inn,
    remittedNu,
    remittances: remits ?? [],
    outputRows,
    inputRows,
    bankLines: (bankLines ?? []).map((b) => ({
      id: b.id,
      txnDate: b.txn_date,
      description: b.description,
      creditNu: num(b.credit_btn),
      debitNu: num(b.debit_btn),
      matchStatus: b.gst_match_status as GstMatchStatus,
      matchRef: b.gst_match_ref,
      remarkCode: b.gst_remark_code as GstRemarkCode,
      remarkNote: b.gst_remark_note,
    })),
  };
}

async function monthsArchive(propertyId: string, fyStart: number) {
  const months = fyMonths(fyStart);
  const yms = months.map((m) => m.ym);
  if (!yms.length) return [];
  const list = yms.map((y) => sqlLiteral(y)).join(",");
  const rows = (await queryRaw(
    `SELECT period_ym, from_day::text, to_day::text, status,
            net_payable_nu::float8 AS net_payable_nu, rrno, filed_at::text
     FROM v2.gst_filings
     WHERE property_id = ${sqlLiteral(propertyId)}::uuid
       AND period_ym IN (${list})
     ORDER BY period_ym`,
  )) as Array<{
    period_ym: string;
    from_day: string;
    to_day: string;
    status: string;
    net_payable_nu: number;
    rrno: string | null;
    filed_at: string | null;
  }>;
  const filed = new Map(
    (rows ?? []).map((r) => [
      r.period_ym,
      {
        periodYm: r.period_ym,
        fromDay: r.from_day,
        toDay: r.to_day,
        status: r.status as GstFilingStatus,
        netPayableNu: num(r.net_payable_nu),
        rrno: r.rrno,
        filedAt: r.filed_at,
      },
    ]),
  );
  const fromDay = months[0] ? periodBounds(months[0].ym).fromDay : "";
  const toDay = months.length ? periodBounds(months[months.length - 1]!.ym).toDay : "";
  const output = fromDay && toDay
    ? ((await queryRaw(
        `SELECT to_char((created_at AT TIME ZONE 'Asia/Thimphu'), 'YYYY-MM') AS ym,
                coalesce(sum(gst_amount), 0)::float8 AS gst
           FROM v2.folio_lines
          WHERE property_id = ${sqlLiteral(propertyId)}::uuid
            AND (created_at AT TIME ZONE 'Asia/Thimphu')::date >= ${sqlLiteral(fromDay)}::date
            AND (created_at AT TIME ZONE 'Asia/Thimphu')::date <= ${sqlLiteral(toDay)}::date
          GROUP BY 1`,
      )) as Array<{ ym: string; gst: number }>)
    : [];
  const input = fromDay && toDay
    ? ((await queryRaw(
        `SELECT to_char(bill_date, 'YYYY-MM') AS ym,
                coalesce(sum(gst_btn), 0)::float8 AS gst
           FROM v2.procurement_bills
          WHERE property_id = ${sqlLiteral(propertyId)}::uuid
            AND status = 'posted' AND voided_at IS NULL
            AND bill_date >= ${sqlLiteral(fromDay)}::date
            AND bill_date <= ${sqlLiteral(toDay)}::date
          GROUP BY 1`,
      )) as Array<{ ym: string; gst: number }>)
    : [];
  const outputByYm = new Map(output.map((r) => [r.ym, num(r.gst)]));
  const inputByYm = new Map(input.map((r) => [r.ym, num(r.gst)]));
  return months.map((m) => {
    const row = filed.get(m.ym);
    const bounds = periodBounds(m.ym);
    const outputGstNu = outputByYm.get(m.ym) ?? 0;
    const inputGstNu = inputByYm.get(m.ym) ?? 0;
    return {
      periodYm: m.ym,
      fromDay: row?.fromDay ?? bounds.fromDay,
      toDay: row?.toDay ?? bounds.toDay,
      status: row?.status ?? ("open" as GstFilingStatus),
      netPayableNu: row?.status === "filed" ? row.netPayableNu : roundNu(outputGstNu - inputGstNu),
      outputGstNu,
      inputGstNu,
      rrno: row?.rrno ?? null,
      filedAt: row?.filedAt ?? null,
    };
  });
}

export async function registerGstRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/gst/filing", async (req, reply) => {
    try {
      assertDb();
      const claims = requireDesk(req, reply);
      if (!claims) return;
      const q = z
        .object({
          propertyId: z.string().uuid(),
          ym: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        })
        .parse(req.query);
      const gate = await assertOwnerOrg(claims, q.propertyId);
      if (!gate.ok) return reply.code(gate.status).send({ ok: false, error: gate.error });

      const ym = q.ym || thimphuYm();
      const gstRegistered = Boolean(gate.property.gst_enabled);
      const books = await liveBooks(q.propertyId, ym, gstRegistered);

      const saved = (await queryRaw(
        `SELECT status, corrections, manual_adj_output_nu::float8 AS manual_adj_output_nu,
                manual_adj_input_nu::float8 AS manual_adj_input_nu,
                rrno, filed_at::text, filed_by, snapshot
         FROM v2.gst_filings
         WHERE property_id = ${sqlLiteral(q.propertyId)}::uuid
           AND period_ym = ${sqlLiteral(ym)}
         LIMIT 1`,
      )) as Array<{
        status: string;
        corrections: GstCorrection[] | string;
        manual_adj_output_nu: number;
        manual_adj_input_nu: number;
        rrno: string | null;
        filed_at: string | null;
        filed_by: string | null;
        snapshot: unknown;
      }>;

      const row = saved?.[0];
      const corrections: GstCorrection[] = row?.corrections
        ? typeof row.corrections === "string"
          ? (JSON.parse(row.corrections) as GstCorrection[])
          : row.corrections
        : [];
      const manualAdjOutputNu = num(row?.manual_adj_output_nu);
      const manualAdjInputNu = num(row?.manual_adj_input_nu);
      const net = computeNetPayable({
        gstRegistered,
        outputGstNu: books.outputGstNu,
        inputGstNu: books.inputGstNu,
        manualAdjOutputNu,
        manualAdjInputNu,
        remittedNu: books.remittedNu,
      });

      const scoreboard = scoreboardFromMatches(
        books.bankLines.map((b) => ({
          id: b.id,
          creditNu: b.creditNu,
          debitNu: b.debitNu,
        })),
        books.bankLines.map((b) => ({
          id: b.id,
          matchStatus: b.matchStatus,
          matchRef: b.matchRef,
          remarkCode: b.remarkCode,
          matchMethod: "stored",
        })),
      );

      const archive = await monthsArchive(q.propertyId, fyStartYearForYm(ym));

      return {
        ok: true as const,
        propertyId: q.propertyId,
        propertyName: gate.property.name,
        gstRegistered,
        periodYm: ym,
        fromDay: books.fromDay,
        toDay: books.toDay,
        status: (row?.status as GstFilingStatus) || "open",
        outputSalesNu: books.outputSalesNu,
        outputGstNu: books.outputGstNu,
        outputExemptNu: books.outputExemptNu,
        inputPurchaseNu: books.inputPurchaseNu,
        inputGstNu: books.inputGstNu,
        inputExemptNu: books.inputExemptNu,
        manualAdjOutputNu,
        manualAdjInputNu,
        corrections,
        remittedNu: books.remittedNu,
        remittances: books.remittances,
        netBeforeRemitNu: net.netBeforeRemitNu,
        netPayableNu: net.netPayableNu,
        remainingNu: net.remainingNu,
        drcGstPaidNu: scoreboard.drcGstPaidNu,
        bankRecon: scoreboard,
        bankLines: books.bankLines,
        outputRows: books.outputRows,
        inputRows: books.inputRows,
        monthsArchive: archive,
        rrno: row?.rrno ?? null,
        filedAt: row?.filed_at ?? null,
        filedBy: row?.filed_by ?? null,
        snapshot: row?.snapshot ?? null,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid query" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "GST filing load failed";
      req.log.error({ err }, "[gst/filing]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  app.post("/v1/gst/filing/save", async (req, reply) => {
    try {
      assertDb();
      const claims = requireDesk(req, reply);
      if (!claims) return;
      const body = z
        .object({
          propertyId: z.string().uuid(),
          periodYm: z.string().regex(/^\d{4}-\d{2}$/),
          status: z.enum(["open", "reconciled", "filed"]).optional(),
          manualAdjOutputNu: z.number().optional(),
          manualAdjInputNu: z.number().optional(),
          corrections: z
            .array(
              z.object({
                id: z.string(),
                side: z.enum(["output", "input"]),
                ref: z.string(),
                note: z.string(),
                deltaNu: z.number(),
                at: z.string(),
              }),
            )
            .optional(),
          rrno: z.string().max(64).optional().nullable(),
          idempotencyKey: z.string().uuid(),
        })
        .parse(req.body);

      const gate = await assertOwnerOrg(claims, body.propertyId);
      if (!gate.ok) return reply.code(gate.status).send({ ok: false, error: gate.error });

      const gstRegistered = Boolean(gate.property.gst_enabled);
      const books = await liveBooks(body.propertyId, body.periodYm, gstRegistered);
      const { fromDay, toDay } = periodBounds(body.periodYm);

      const existing = (await queryRaw(
        `SELECT id::text, status, corrections, manual_adj_output_nu::float8,
                manual_adj_input_nu::float8, rrno
         FROM v2.gst_filings
         WHERE property_id = ${sqlLiteral(body.propertyId)}::uuid
           AND period_ym = ${sqlLiteral(body.periodYm)}
         LIMIT 1`,
      )) as Array<{
        id: string;
        status: string;
        corrections: unknown;
        manual_adj_output_nu: number;
        manual_adj_input_nu: number;
        rrno: string | null;
      }>;

      const prev = existing?.[0];
      const corrections = body.corrections ?? (prev?.corrections as GstCorrection[]) ?? [];
      const manualAdjOutputNu =
        body.manualAdjOutputNu ?? num(prev?.manual_adj_output_nu);
      const manualAdjInputNu = body.manualAdjInputNu ?? num(prev?.manual_adj_input_nu);
      const status = body.status ?? (prev?.status as GstFilingStatus) ?? "open";
      const rrno = body.rrno === undefined ? prev?.rrno ?? null : body.rrno;
      const net = computeNetPayable({
        gstRegistered,
        outputGstNu: books.outputGstNu,
        inputGstNu: books.inputGstNu,
        manualAdjOutputNu,
        manualAdjInputNu,
        remittedNu: books.remittedNu,
      });

      const filedAt =
        status === "filed" ? "now()" : "NULL";
      const filedBy =
        status === "filed"
          ? sqlLiteral(claims.staffName || claims.sub)
          : "NULL";
      const snapshot =
        status === "filed"
          ? sqlLiteral(
              JSON.stringify({
                outputGstNu: books.outputGstNu,
                inputGstNu: books.inputGstNu,
                netPayableNu: net.netPayableNu,
                remittedNu: books.remittedNu,
                filedAt: new Date().toISOString(),
                idempotencyKey: body.idempotencyKey,
              }),
            )
          : "NULL";

      await queryRaw(
        `INSERT INTO v2.gst_filings (
           property_id, period_ym, from_day, to_day, status,
           output_sales_nu, output_gst_nu, output_exempt_nu,
           input_purchase_nu, input_gst_nu, input_exempt_nu,
           manual_adj_output_nu, manual_adj_input_nu, corrections,
           net_payable_nu, rrno, filed_at, filed_by, snapshot, updated_at
         ) VALUES (
           ${sqlLiteral(body.propertyId)}::uuid,
           ${sqlLiteral(body.periodYm)},
           ${sqlLiteral(fromDay)}::date,
           ${sqlLiteral(toDay)}::date,
           ${sqlLiteral(status)},
           ${books.outputSalesNu}, ${books.outputGstNu}, ${books.outputExemptNu},
           ${books.inputPurchaseNu}, ${books.inputGstNu}, ${books.inputExemptNu},
           ${manualAdjOutputNu}, ${manualAdjInputNu},
           ${sqlLiteral(JSON.stringify(corrections))}::jsonb,
           ${net.netPayableNu},
           ${rrno == null ? "NULL" : sqlLiteral(rrno)},
           ${filedAt === "now()" ? "now()" : "NULL"},
           ${filedBy},
           ${snapshot === "NULL" ? "NULL" : `${snapshot}::jsonb`},
           now()
         )
         ON CONFLICT (property_id, period_ym) DO UPDATE SET
           from_day = EXCLUDED.from_day,
           to_day = EXCLUDED.to_day,
           status = EXCLUDED.status,
           output_sales_nu = EXCLUDED.output_sales_nu,
           output_gst_nu = EXCLUDED.output_gst_nu,
           output_exempt_nu = EXCLUDED.output_exempt_nu,
           input_purchase_nu = EXCLUDED.input_purchase_nu,
           input_gst_nu = EXCLUDED.input_gst_nu,
           input_exempt_nu = EXCLUDED.input_exempt_nu,
           manual_adj_output_nu = EXCLUDED.manual_adj_output_nu,
           manual_adj_input_nu = EXCLUDED.manual_adj_input_nu,
           corrections = EXCLUDED.corrections,
           net_payable_nu = EXCLUDED.net_payable_nu,
           rrno = EXCLUDED.rrno,
           filed_at = CASE WHEN EXCLUDED.status = 'filed' THEN coalesce(v2.gst_filings.filed_at, now()) ELSE v2.gst_filings.filed_at END,
           filed_by = CASE WHEN EXCLUDED.status = 'filed' THEN coalesce(v2.gst_filings.filed_by, EXCLUDED.filed_by) ELSE v2.gst_filings.filed_by END,
           snapshot = CASE WHEN EXCLUDED.status = 'filed' THEN coalesce(v2.gst_filings.snapshot, EXCLUDED.snapshot) ELSE v2.gst_filings.snapshot END,
           version = v2.gst_filings.version + 1,
           updated_at = now()`,
      );

      return {
        ok: true as const,
        periodYm: body.periodYm,
        status,
        netPayableNu: net.netPayableNu,
        remainingNu: net.remainingNu,
        rrno,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "GST filing save failed";
      req.log.error({ err }, "[gst/filing/save]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  app.post("/v1/gst/filing/auto-match", async (req, reply) => {
    try {
      assertDb();
      const claims = requireDesk(req, reply);
      if (!claims) return;
      const body = z
        .object({
          propertyId: z.string().uuid(),
          periodYm: z.string().regex(/^\d{4}-\d{2}$/),
        })
        .parse(req.body);
      const gate = await assertOwnerOrg(claims, body.propertyId);
      if (!gate.ok) return reply.code(gate.status).send({ ok: false, error: gate.error });

      const gstRegistered = Boolean(gate.property.gst_enabled);
      const books = await liveBooks(body.propertyId, body.periodYm, gstRegistered);

      const sales = books.outputRows.map((r) => ({
        id: r.id,
        day: r.day,
        serial: r.ref,
        totalNu: roundNu(r.salesNu + r.gstNu),
        partyName: r.description,
        journalRefs: [],
        mop: "folio",
      }));
      const purchases = books.inputRows.map((r) => ({
        id: r.id,
        day: r.day,
        ref: r.ref,
        totalNu: r.totalNu,
        supplier: r.supplier,
      }));

      const matches = autoMatchBankLines({
        lines: books.bankLines.map((b) => ({
          id: b.id,
          txnDate: b.txnDate,
          description: b.description,
          creditNu: b.creditNu,
          debitNu: b.debitNu,
          category: "",
        })),
        sales,
        purchases,
      });

      for (const m of matches) {
        await queryRaw(
          `UPDATE v2.bank_statement_lines
           SET gst_match_status = ${sqlLiteral(m.matchStatus)},
               gst_match_ref = ${sqlLiteral(m.matchRef)},
               gst_remark_code = ${sqlLiteral(m.remarkCode)}
           WHERE id = ${sqlLiteral(m.id)}::uuid
             AND property_id = ${sqlLiteral(body.propertyId)}::uuid`,
        );
      }

      const board = scoreboardFromMatches(
        books.bankLines.map((b) => ({
          id: b.id,
          creditNu: b.creditNu,
          debitNu: b.debitNu,
        })),
        matches,
      );

      return { ok: true as const, matched: matches.length, bankRecon: board, matches };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "GST auto-match failed";
      req.log.error({ err }, "[gst/filing/auto-match]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  app.post("/v1/gst/filing/bank-line", async (req, reply) => {
    try {
      assertDb();
      const claims = requireDesk(req, reply);
      if (!claims) return;
      const body = z
        .object({
          propertyId: z.string().uuid(),
          lineId: z.string().uuid(),
          matchStatus: z.enum(["unmatched", "matched", "split", "manual", "other"]),
          matchRef: z.string().max(128).optional().default(""),
          remarkCode: z.string().max(32).optional().default(""),
          remarkNote: z.string().max(500).optional().default(""),
        })
        .parse(req.body);
      const gate = await assertOwnerOrg(claims, body.propertyId);
      if (!gate.ok) return reply.code(gate.status).send({ ok: false, error: gate.error });

      await queryRaw(
        `UPDATE v2.bank_statement_lines
         SET gst_match_status = ${sqlLiteral(body.matchStatus)},
             gst_match_ref = ${sqlLiteral(body.matchRef ?? "")},
             gst_remark_code = ${sqlLiteral(body.remarkCode ?? "")},
             gst_remark_note = ${sqlLiteral(body.remarkNote ?? "")}
         WHERE id = ${sqlLiteral(body.lineId)}::uuid
           AND property_id = ${sqlLiteral(body.propertyId)}::uuid`,
      );
      return { ok: true as const, lineId: body.lineId };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "Bank line patch failed";
      req.log.error({ err }, "[gst/filing/bank-line]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  app.post("/v1/gst/remittance", async (req, reply) => {
    try {
      assertDb();
      const claims = requireDesk(req, reply);
      if (!claims) return;
      const body = z
        .object({
          propertyId: z.string().uuid(),
          periodYm: z.string().regex(/^\d{4}-\d{2}$/),
          amountBtn: z.number().positive(),
          paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          rrno: z.string().max(64).optional(),
          reference: z.string().max(128).optional(),
          note: z.string().max(500).optional(),
          bankLineId: z.string().uuid().optional(),
          idempotencyKey: z.string().uuid(),
        })
        .parse(req.body);
      const gate = await assertOwnerOrg(claims, body.propertyId);
      if (!gate.ok) return reply.code(gate.status).send({ ok: false, error: gate.error });

      const existing = (await queryRaw(
        `SELECT id::text, amount_btn::float8 AS amount_btn
         FROM v2.gst_remittances
         WHERE property_id = ${sqlLiteral(body.propertyId)}::uuid
           AND idempotency_key = ${sqlLiteral(body.idempotencyKey)}::uuid
         LIMIT 1`,
      )) as Array<{ id: string; amount_btn: number }>;
      if (existing?.[0]) {
        return {
          ok: true as const,
          id: existing[0].id,
          amountBtn: num(existing[0].amount_btn),
          idempotentReplay: true,
        };
      }

      const inserted = (await queryRaw(
        `INSERT INTO v2.gst_remittances (
           property_id, period_ym, amount_btn, paid_on, rrno, reference, note,
           bank_line_id, staff_id, idempotency_key
         ) VALUES (
           ${sqlLiteral(body.propertyId)}::uuid,
           ${sqlLiteral(body.periodYm)},
           ${body.amountBtn},
           ${sqlLiteral(body.paidOn)}::date,
           ${body.rrno ? sqlLiteral(body.rrno) : "NULL"},
           ${body.reference ? sqlLiteral(body.reference) : "NULL"},
           ${body.note ? sqlLiteral(body.note) : "NULL"},
           ${body.bankLineId ? `${sqlLiteral(body.bankLineId)}::uuid` : "NULL"},
           ${claims.staffId ? `${sqlLiteral(claims.staffId)}::uuid` : "NULL"},
           ${sqlLiteral(body.idempotencyKey)}::uuid
         )
         RETURNING id::text`,
      )) as Array<{ id: string }>;

      return {
        ok: true as const,
        id: inserted[0]?.id,
        amountBtn: body.amountBtn,
        idempotentReplay: false,
      };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid body" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "GST remittance failed";
      req.log.error({ err }, "[gst/remittance]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });

  app.get("/v1/gst/workbook", async (req, reply) => {
    try {
      assertDb();
      const claims = requireDesk(req, reply);
      if (!claims) return;
      const q = z
        .object({
          propertyId: z.string().uuid(),
          ym: z.string().regex(/^\d{4}-\d{2}$/),
          format: z.enum(["json", "csv"]).optional().default("json"),
        })
        .parse(req.query);
      const gate = await assertOwnerOrg(claims, q.propertyId);
      if (!gate.ok) return reply.code(gate.status).send({ ok: false, error: gate.error });

      const gstRegistered = Boolean(gate.property.gst_enabled);
      const books = await liveBooks(q.propertyId, q.ym, gstRegistered);
      const net = computeNetPayable({
        gstRegistered,
        outputGstNu: books.outputGstNu,
        inputGstNu: books.inputGstNu,
        remittedNu: books.remittedNu,
      });

      const sheets = buildGstWorkbook({
        propertyName: gate.property.name,
        periodYm: q.ym,
        outputGstNu: books.outputGstNu,
        inputGstNu: books.inputGstNu,
        netPayableNu: net.netPayableNu,
        remittedNu: books.remittedNu,
        sales: books.outputRows.map((r) => ({
          serial: r.ref,
          at: r.day,
          partyName: r.description,
          mop: "folio",
          totalNu: roundNu(r.salesNu + r.gstNu),
          gstNu: r.gstNu,
        })),
        purchases: books.inputRows.map((r) => ({
          billRef: r.ref,
          supplierName: r.supplier,
          mode: "posted",
          landedAt: r.day,
          taxableNu: r.purchaseNu,
          gstNu: r.gstNu,
          totalNu: r.totalNu,
        })),
        bankLines: books.bankLines.map((b) => ({
          txnDate: b.txnDate,
          description: b.description,
          debitNu: b.debitNu,
          creditNu: b.creditNu,
          matchStatus: b.matchStatus,
          remarkCode: b.remarkCode,
        })),
      });

      if (q.format === "csv") {
        const csv = sheets.map((s) => `# ${s.name}\n${sheetToCsv(s)}`).join("\n\n");
        return reply
          .header("content-type", "text/csv; charset=utf-8")
          .header(
            "content-disposition",
            `attachment; filename="gst-${q.ym}.csv"`,
          )
          .send(csv);
      }

      return { ok: true as const, sheets };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ ok: false, error: err.issues[0]?.message ?? "Invalid query" });
      }
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      const message = err instanceof Error ? err.message : "GST workbook failed";
      req.log.error({ err }, "[gst/workbook]");
      return reply.code(status).send({ ok: false, error: message });
    }
  });
}

// silence unused helper when owner path uses assertOwnerOrg only
void assertPropertyAccess;

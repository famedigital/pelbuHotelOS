/**
 * DB-path proof for group-billing commands. Runs only against a throwaway
 * database: set GROUP_BILLING_DB_URL (never a live property database).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { closeDb, initDbFromEnv, queryParams } from "@hos-v2/db";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./group-billing.js";

const url = process.env.GROUP_BILLING_DB_URL;
const PROPERTY = crypto.randomUUID();
const ORG = crypto.randomUUID();
const FOLIO_A = crypto.randomUUID();
const FOLIO_B = crypto.randomUUID();

function ctx(): CommandContext {
  return {
    actor: { staffId: "staff-db", role: "fo", propertyId: PROPERTY, tenantId: PROPERTY },
    emit: () => undefined,
    audit: () => undefined,
  };
}

async function run<T>(name: string, input: Record<string, unknown>) {
  const fn = commandHandlers.get(name);
  assert.ok(fn);
  return (await fn({ propertyId: PROPERTY, ...input }, ctx())) as CommandResult<T>;
}

async function balance(folioId: string): Promise<number> {
  const r = await queryParams<{ b: string }>(
    `SELECT COALESCE(SUM(total_amount),0)::text AS b FROM v2.folio_lines WHERE folio_id = $1::uuid`,
    [folioId],
  );
  return Number(r[0]?.b ?? 0);
}

describe("group-billing commands (DB path)", { skip: !url }, () => {
  before(async () => {
    process.env.DATABASE_URL = url;
    delete process.env.SUPABASE_INTERNAL_URL;
    initDbFromEnv();
    store.ensureDemoProperty(PROPERTY);
    await queryParams(`INSERT INTO v2.organizations (id, name) VALUES ($1::uuid, 'gb-scratch')`, [ORG]);
    await queryParams(
      `INSERT INTO v2.properties (id, organization_id, slug, name, current_business_date)
       VALUES ($1::uuid, $2::uuid, $3, 'GB scratch', CURRENT_DATE)`,
      [PROPERTY, ORG, `e2e-gb-${PROPERTY.slice(0, 8)}`],
    );
    for (const [folio, net] of [
      [FOLIO_A, 10000],
      [FOLIO_B, 5000],
    ] as const) {
      const booking = crypto.randomUUID();
      await queryParams(
        `INSERT INTO v2.bookings (id, property_id, confirmation_no, check_in, check_out)
         VALUES ($1::uuid, $2::uuid, $3, CURRENT_DATE, CURRENT_DATE + 2)`,
        [booking, PROPERTY, `GB-${booking.slice(0, 6)}`],
      );
      await queryParams(
        `INSERT INTO v2.folios (id, property_id, booking_id, payer_type) VALUES ($1::uuid, $2::uuid, $3::uuid, 'agent')`,
        [folio, PROPERTY, booking],
      );
      const sc = net * 0.1;
      const gst = (net + sc) * 0.05;
      await queryParams(
        `INSERT INTO v2.folio_lines (property_id, folio_id, kind, description, net_amount, sc_amount, gst_amount, total_amount, idempotency_key)
         VALUES ($1::uuid, $2::uuid, 'room', 'Room charge', $3, $4, $5, $6, gen_random_uuid())`,
        [PROPERTY, folio, net, sc, gst, net + sc + gst],
      );
      store.folios.push({ id: folio, propertyId: PROPERTY, bookingId: booking, payerType: "agent", status: "open", balance: net + sc + gst });
    }
  });

  after(async () => {
    await closeDb();
  });

  it("SC exemption posts one delta line and replays without a second", async () => {
    const key = crypto.randomUUID();
    const input = {
      folioIds: [FOLIO_A],
      scExempt: true,
      gstExempt: false,
      tdsApplies: true,
      reason: "Agency contract · no SC",
      idempotencyKey: key,
    };
    const [a, b] = await Promise.all([
      run("finance.setFolioTaxPolicy", input),
      run("finance.setFolioTaxPolicy", input),
    ]);
    assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
    const lines = await queryParams<{ n: number }>(
      `SELECT count(*)::int AS n FROM v2.folio_lines WHERE folio_id = $1::uuid AND kind = 'tax_policy'`,
      [FOLIO_A],
    );
    assert.equal(lines[0]?.n, 1);
    assert.equal(await balance(FOLIO_A), 10500);
    const pol = await queryParams<{ sc_exempt: boolean; tds_applies: boolean }>(
      `SELECT sc_exempt, tds_applies FROM v2.folio_tax_policies WHERE folio_id = $1::uuid`,
      [FOLIO_A],
    );
    assert.deepEqual(pol[0], { sc_exempt: true, tds_applies: true });
  });

  it("get reports policy and zero drift", async () => {
    const r = await run<{ lockedBy: string | null; folios: { folioId: string; drift: number }[] }>(
      "finance.getFolioTaxPolicies",
      { folioIds: [FOLIO_A, FOLIO_B] },
    );
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.data.lockedBy, null);
    assert.deepEqual(r.data.folios.map((f) => f.drift), [0, 0]);
  });

  it("settlement is atomic, idempotent under a double submit, and clears balances", async () => {
    const key = crypto.randomUUID();
    const total = 10500 + 5775;
    const tds = 315;
    const input = {
      agentName: "Druk Asia",
      channel: "BNB",
      referenceNo: "NEFT-001",
      cashReceived: total - tds,
      tdsAmount: tds,
      allocations: [
        { folioId: FOLIO_A, amount: 10500 },
        { folioId: FOLIO_B, amount: 5775 },
      ],
      idempotencyKey: key,
    };
    const [a, b] = await Promise.all([
      run("finance.bulkAgentSettlement", input),
      run("finance.bulkAgentSettlement", input),
    ]);
    assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
    const headers = await queryParams<{ n: number }>(
      `SELECT count(*)::int AS n FROM v2.ta_bulk_settlements WHERE property_id = $1::uuid`,
      [PROPERTY],
    );
    assert.equal(headers[0]?.n, 1);
    assert.equal(await balance(FOLIO_A), 0);
    assert.equal(await balance(FOLIO_B), 0);
    const pays = await queryParams<{ method: string; s: string }>(
      `SELECT method, SUM(amount)::text AS s FROM v2.payments WHERE property_id = $1::uuid GROUP BY method ORDER BY method`,
      [PROPERTY],
    );
    assert.deepEqual(
      pays.map((p) => [p.method, Number(p.s)]),
      [
        ["bank", total - tds],
        ["tds", tds],
      ],
    );
  });

  it("over-allocation rolls back with nothing written", async () => {
    const before = await queryParams<{ n: number }>(`SELECT count(*)::int AS n FROM v2.payments WHERE property_id = $1::uuid`, [PROPERTY]);
    const r = await run("finance.bulkAgentSettlement", {
      agentName: "Druk Asia",
      channel: "Cash",
      cashReceived: 100,
      tdsAmount: 0,
      allocations: [{ folioId: FOLIO_A, amount: 100 }],
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(r.ok, false);
    const afterRows = await queryParams<{ n: number }>(`SELECT count(*)::int AS n FROM v2.payments WHERE property_id = $1::uuid`, [PROPERTY]);
    assert.equal(afterRows[0]?.n, before[0]?.n);
  });

  it("issued tax invoice locks the policy", async () => {
    await queryParams(
      `INSERT INTO v2.fiscal_docs (property_id, folio_id, kind, doc_no, status) VALUES ($1::uuid, $2::uuid, 'INV', $3, 'issued')`,
      [PROPERTY, FOLIO_B, `INV-GB-${PROPERTY.slice(0, 6)}`],
    );
    const r = await run("finance.setFolioTaxPolicy", {
      folioIds: [FOLIO_B],
      scExempt: true,
      gstExempt: true,
      tdsApplies: false,
      reason: "after invoice",
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.code, "FISCAL_LOCKED");
  });
});

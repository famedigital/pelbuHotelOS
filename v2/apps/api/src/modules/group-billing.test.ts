import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./group-billing.js";

const PROPERTY = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const FOLIO_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FOLIO_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function ctx(propertyId = PROPERTY, role = "fo"): CommandContext {
  return {
    actor: { staffId: "staff-1", role, propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

async function run<T>(name: string, input: Record<string, unknown>, c = ctx()) {
  const fn = commandHandlers.get(name);
  assert.ok(fn, `${name} registered`);
  return (await fn({ propertyId: PROPERTY, ...input }, c)) as CommandResult<T>;
}

type PolicyData = {
  folios: { folioId: string; line: { scAmount: number; gstAmount: number; totalAmount: number } | null; balance: number }[];
};
type SettleData = { total: number; folios: { folioId: string; lines: { totalAmount: number; description: string }[]; balance: number }[] };

function seedFolio(id: string, payerType: "agent" | "guest", net: number) {
  const sc = Math.round(net * 0.1);
  const gst = Math.round((net + sc) * 0.05);
  store.folios.push({ id, propertyId: PROPERTY, bookingId: crypto.randomUUID(), payerType, status: "open", balance: net + sc + gst });
  store.folioLines.push({
    id: crypto.randomUUID(),
    folioId: id,
    propertyId: PROPERTY,
    description: "Room charge",
    net,
    scAmount: sc,
    gstAmount: gst,
    totalAmount: net + sc + gst,
    sourceType: "room",
    sourceId: id,
    stream: "master",
  });
}

describe("group-billing commands (memory path)", () => {
  beforeEach(() => {
    store.folios = [];
    store.folioLines = [];
    store.fiscalDocs = [];
    store.ensureDemoProperty(PROPERTY);
    seedFolio(FOLIO_A, "agent", 10000);
    seedFolio(FOLIO_B, "agent", 5000);
  });

  it("GST exemption posts an append-only delta and is idempotent", async () => {
    const key = crypto.randomUUID();
    const input = {
      folioIds: [FOLIO_A],
      scExempt: false,
      gstExempt: true,
      tdsApplies: true,
      reason: "Export of service · USD tour",
      idempotencyKey: key,
    };
    const first = await run<PolicyData>("finance.setFolioTaxPolicy", input);
    assert.ok(first.ok);
    if (!first.ok) return;
    assert.equal(first.data.folios[0]?.line?.gstAmount, -550);
    assert.equal(first.data.folios[0]?.balance, 11000);
    const linesAfter = store.folioLines.length;

    const replay = await run<PolicyData>("finance.setFolioTaxPolicy", input);
    assert.ok(replay.ok);
    assert.equal(store.folioLines.length, linesAfter);

    const restore = await run<PolicyData>("finance.setFolioTaxPolicy", {
      ...input,
      gstExempt: false,
      idempotencyKey: crypto.randomUUID(),
    });
    assert.ok(restore.ok);
    if (!restore.ok) return;
    assert.equal(restore.data.folios[0]?.line?.gstAmount, 550);
    assert.equal(restore.data.folios[0]?.balance, 11550);
  });

  it("refuses once a tax invoice is issued on the folio", async () => {
    store.fiscalDocs.push({
      id: crypto.randomUUID(),
      propertyId: PROPERTY,
      folioId: FOLIO_A,
      kind: "INV",
      docNo: "INV-2026-0042",
      status: "issued",
      settlementStatus: "unpaid",
      amount: 11550,
      party: "Agent",
      partyType: "agent",
      at: new Date().toISOString(),
    });
    const r = await run("finance.setFolioTaxPolicy", {
      folioIds: [FOLIO_A],
      scExempt: true,
      gstExempt: true,
      tdsApplies: false,
      reason: "late change",
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.code, "FISCAL_LOCKED");
  });

  it("refuses guest folios and other properties", async () => {
    seedFolio("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "guest", 1000);
    const guest = await run("finance.setFolioTaxPolicy", {
      folioIds: ["cccccccc-cccc-4ccc-8ccc-cccccccccccc"],
      scExempt: true,
      gstExempt: false,
      tdsApplies: false,
      reason: "not allowed",
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(guest.ok, false);

    const tenant = await run(
      "finance.setFolioTaxPolicy",
      {
        folioIds: [FOLIO_A],
        scExempt: true,
        gstExempt: false,
        tdsApplies: false,
        reason: "cross tenant",
        idempotencyKey: crypto.randomUUID(),
      },
      ctx(OTHER),
    );
    assert.equal(tenant.ok, false);
    if (tenant.ok) return;
    assert.equal(tenant.code, "TENANT");
  });

  it("bulk settlement clears folios with cash + TDS legs and replays safely", async () => {
    const key = crypto.randomUUID();
    const input = {
      agentName: "Yangphel Adventure Travel",
      channel: "mBoB",
      referenceNo: "TXN-88",
      cashReceived: 16632,
      tdsAmount: 693,
      allocations: [
        { folioId: FOLIO_A, amount: 11550 },
        { folioId: FOLIO_B, amount: 5775 },
      ],
      idempotencyKey: key,
    };
    const r = await run<SettleData>("finance.bulkAgentSettlement", input);
    assert.ok(r.ok, r.ok ? "" : r.error);
    if (!r.ok) return;
    assert.equal(r.data.total, 17325);
    for (const f of r.data.folios) assert.equal(f.balance, 0);
    assert.ok(r.data.folios[0]?.lines.some((l) => l.description.startsWith("TDS withheld")));
    const count = store.folioLines.length;

    const replay = await run<SettleData>("finance.bulkAgentSettlement", input);
    assert.ok(replay.ok);
    assert.equal(store.folioLines.length, count);
  });

  it("bulk settlement refuses over-allocation", async () => {
    const r = await run("finance.bulkAgentSettlement", {
      agentName: "Agent",
      channel: "Cash",
      cashReceived: 20000,
      tdsAmount: 0,
      allocations: [{ folioId: FOLIO_A, amount: 20000 }],
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.error, "SETTLEMENT_EXCEEDS_FOLIO_BALANCE");
  });
});

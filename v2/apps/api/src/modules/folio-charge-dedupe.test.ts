import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-c.js";

const PROPERTY = "66666666-6666-4666-8666-666666666666";
const FOLIO = "77777777-7777-4777-8777-777777777777";
const OTHER_FOLIO = "88888888-8888-4888-8888-888888888888";
const TEST_MANAGER_PIN = "246813";
process.env.DEV_MANAGER_PIN = TEST_MANAGER_PIN;

function ctx(): CommandContext {
  return {
    actor: { staffId: "staff-1", role: "gm", propertyId: PROPERTY, tenantId: PROPERTY },
    emit: () => undefined,
    audit: () => undefined,
  };
}

type ChargeAck = { id: string; totalAmount: number; balance: number; idempotent?: boolean };

async function post(input: Record<string, unknown>) {
  const fn = commandHandlers.get("finance.postCharge");
  assert.ok(fn, "finance.postCharge registered");
  return (await fn(
    { propertyId: PROPERTY, folioId: FOLIO, kind: "lost_key", ...input },
    ctx(),
  )) as CommandResult<ChargeAck>;
}

async function voidLine(lineId: string) {
  const fn = commandHandlers.get("finance.voidLineWithReversal");
  assert.ok(fn, "finance.voidLineWithReversal registered");
  return (await fn(
    {
      propertyId: PROPERTY,
      folioId: FOLIO,
      lineId,
      reason: "wrong night",
      managerPin: TEST_MANAGER_PIN,
      idempotencyKey: crypto.randomUUID(),
    },
    ctx(),
  )) as CommandResult<{ reversalId: string }>;
}

function linesOn(folioId: string) {
  return store.folioLines.filter((l) => l.folioId === folioId);
}

function folioBalance(folioId: string): number {
  return store.folios.find((f) => f.id === folioId)?.balance ?? Number.NaN;
}

describe("finance.postCharge duplicates by idempotency key only", () => {
  beforeEach(() => {
    store.ensureDemoProperty(PROPERTY);
    store.folioLines = store.folioLines.filter((l) => l.propertyId !== PROPERTY);
    store.folios = store.folios.filter((f) => f.propertyId !== PROPERTY);
    for (const id of [FOLIO, OTHER_FOLIO]) {
      store.folios.push({
        id,
        propertyId: PROPERTY,
        bookingId: crypto.randomUUID(),
        payerType: "guest",
        status: "open",
        balance: 0,
      });
    }
  });

  it("posts two identical lost-key charges with different keys as two lines", async () => {
    const a = await post({ description: "Lost key", netAmount: 500, idempotencyKey: crypto.randomUUID() });
    const b = await post({ description: "Lost key", netAmount: 500, idempotencyKey: crypto.randomUUID() });
    assert.equal(a.ok && b.ok, true);
    assert.equal(linesOn(FOLIO).length, 2);
    if (a.ok && b.ok) assert.notEqual(a.data.id, b.data.id);
    assert.equal(folioBalance(FOLIO), (a.ok ? a.data.totalAmount : 0) * 2);
  });

  it("returns the same line when the same key is retried", async () => {
    const key = crypto.randomUUID();
    const a = await post({ description: "Laundry · bag 4", netAmount: 300, kind: "laundry", idempotencyKey: key });
    const b = await post({ description: "Laundry · bag 4", netAmount: 300, kind: "laundry", idempotencyKey: key });
    assert.ok(a.ok && b.ok);
    if (!a.ok || !b.ok) return;
    assert.equal(b.data.id, a.data.id);
    assert.equal(b.data.idempotent, true);
    assert.equal(linesOn(FOLIO).length, 1);
    assert.equal(folioBalance(FOLIO), a.data.totalAmount);
  });

  it("re-posts a night after its earlier line was reversed (new key)", async () => {
    const first = await post({
      description: "Room · Deluxe · 2026-12-24",
      netAmount: 4000,
      kind: "room",
      idempotencyKey: crypto.randomUUID(),
    });
    assert.ok(first.ok);
    if (!first.ok) return;
    const reversed = await voidLine(first.data.id);
    assert.equal(reversed.ok, true);
    assert.equal(folioBalance(FOLIO), 0);

    const again = await post({
      description: "Room · Deluxe · 2026-12-24",
      netAmount: 4000,
      kind: "room",
      idempotencyKey: crypto.randomUUID(),
    });
    assert.ok(again.ok);
    if (!again.ok) return;
    assert.notEqual(again.data.id, first.data.id);
    assert.equal(folioBalance(FOLIO), first.data.totalAmount);
  });

  it("refuses to replay a key whose line was reversed", async () => {
    const key = crypto.randomUUID();
    const first = await post({ description: "Minibar", netAmount: 200, kind: "minibar", idempotencyKey: key });
    assert.ok(first.ok);
    if (!first.ok) return;
    await voidLine(first.data.id);
    const replay = await post({ description: "Minibar", netAmount: 200, kind: "minibar", idempotencyKey: key });
    assert.equal(replay.ok, false);
    if (!replay.ok) assert.equal(replay.code, "IDEMPOTENCY_REVERSED");
    assert.equal(folioBalance(FOLIO), 0);
  });

  it("taxes each charge kind by its policy", async () => {
    type Taxed = { scAmount: number; gstAmount: number; totalAmount: number };
    const damage = (await post({ description: "Broken lamp", netAmount: 1000, kind: "damage", idempotencyKey: crypto.randomUUID() })) as CommandResult<Taxed>;
    const paidOut = (await post({ description: "Taxi paid for guest", netAmount: 850, kind: "paid_out", idempotencyKey: crypto.randomUUID() })) as CommandResult<Taxed>;
    const cab = (await post({ description: "Hotel cab · airport", netAmount: 1000, kind: "transport", idempotencyKey: crypto.randomUUID() })) as CommandResult<Taxed>;
    assert.ok(damage.ok && paidOut.ok && cab.ok);
    if (!damage.ok || !paidOut.ok || !cab.ok) return;
    assert.equal(damage.data.scAmount, 0);
    assert.equal(paidOut.data.scAmount, 0);
    assert.equal(paidOut.data.gstAmount, 0);
    assert.equal(paidOut.data.totalAmount, 850);
    assert.equal(cab.data.scAmount, 100);
  });

  it("refuses a key already used on another folio", async () => {
    const key = crypto.randomUUID();
    const a = await post({ description: "Cab", netAmount: 1500, kind: "transport", idempotencyKey: key });
    assert.equal(a.ok, true);
    const b = await post({
      folioId: OTHER_FOLIO,
      description: "Cab",
      netAmount: 1500,
      kind: "transport",
      idempotencyKey: key,
    });
    assert.equal(b.ok, false);
    if (!b.ok) assert.equal(b.code, "IDEMPOTENCY_KEY_CONFLICT");
    assert.equal(linesOn(OTHER_FOLIO).length, 0);
  });
});

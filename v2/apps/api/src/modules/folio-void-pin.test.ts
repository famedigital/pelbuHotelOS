import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-c.js";

const PROPERTY = "99999999-9999-4999-8999-999999999999";
const FOLIO = "aaaaaaaa-9999-4999-8999-999999999999";
const PIN = "135790";
process.env.DEV_MANAGER_PIN = PIN;

function ctx(role = "gm"): CommandContext {
  return {
    actor: { staffId: "staff-1", role, propertyId: PROPERTY, tenantId: PROPERTY },
    emit: () => undefined,
    audit: () => undefined,
  };
}

async function postLine(): Promise<string> {
  const fn = commandHandlers.get("finance.postCharge")!;
  const res = (await fn(
    {
      propertyId: PROPERTY,
      folioId: FOLIO,
      description: "Minibar",
      netAmount: 300,
      kind: "minibar",
      idempotencyKey: crypto.randomUUID(),
    },
    ctx(),
  )) as CommandResult<{ id: string }>;
  assert.ok(res.ok);
  return res.ok ? res.data.id : "";
}

async function voidLine(lineId: string, extra: Record<string, unknown>, role = "gm") {
  const fn = commandHandlers.get("finance.voidLineWithReversal")!;
  return (await fn(
    {
      propertyId: PROPERTY,
      folioId: FOLIO,
      lineId,
      reason: "Posted to wrong room",
      idempotencyKey: crypto.randomUUID(),
      ...extra,
    },
    ctx(role),
  )) as CommandResult<{ reversalId: string }>;
}

function balance() {
  return store.folios.find((f) => f.id === FOLIO)!.balance;
}

describe("finance.voidLineWithReversal needs a manager PIN on the server", () => {
  beforeEach(() => {
    store.ensureDemoProperty(PROPERTY);
    store.folioLines = store.folioLines.filter((l) => l.propertyId !== PROPERTY);
    store.folios = store.folios.filter((f) => f.propertyId !== PROPERTY);
    store.folios.push({
      id: FOLIO,
      propertyId: PROPERTY,
      bookingId: crypto.randomUUID(),
      payerType: "guest",
      status: "open",
      balance: 0,
    });
  });

  it("rejects a void with no PIN", async () => {
    const lineId = await postLine();
    const before = balance();
    const res = await voidLine(lineId, {});
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "PIN");
    assert.equal(balance(), before);
  });

  it("replays an existing reversal without a PIN (nothing moves)", async () => {
    const lineId = await postLine();
    const first = await voidLine(lineId, { managerPin: PIN });
    assert.ok(first.ok);
    const replay = await voidLine(lineId, {});
    assert.ok(replay.ok);
    if (first.ok && replay.ok) assert.equal(replay.data.reversalId, first.data.reversalId);
    assert.equal(balance(), 0);
  });

  it("rejects a PIN that is not 4–8 digits", async () => {
    const lineId = await postLine();
    await assert.rejects(voidLine(lineId, { managerPin: "12" }));
    await assert.rejects(voidLine(lineId, { managerPin: "12ab" }));
  });

  it("rejects a wrong manager PIN and leaves the bill unchanged", async () => {
    const lineId = await postLine();
    const before = balance();
    const res = await voidLine(lineId, { managerPin: "000000" });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "PIN");
    assert.equal(balance(), before);
  });

  it("rejects a blank reason", async () => {
    const lineId = await postLine();
    await assert.rejects(voidLine(lineId, { managerPin: PIN, reason: " " }));
  });

  it("reverses the line with a valid manager PIN", async () => {
    const lineId = await postLine();
    const res = await voidLine(lineId, { managerPin: PIN });
    assert.equal(res.ok, true);
    assert.equal(balance(), 0);
  });

  it("refuses staff without finance write even with a PIN", async () => {
    const lineId = await postLine();
    const res = await voidLine(lineId, { managerPin: PIN }, "housekeeping");
    assert.equal(res.ok, false);
  });
});

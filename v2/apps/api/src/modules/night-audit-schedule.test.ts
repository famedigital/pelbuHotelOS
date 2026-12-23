import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store, type BookingRow } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-b.js";
import "./wave-c.js";

const DATE = "2026-12-24";
process.env.DEV_MANAGER_PIN = "246813";

function ctx(propertyId: string): CommandContext {
  return {
    actor: { staffId: "staff-1", role: "gm", propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

/** Fresh property per test so audit runs and business dates never leak between cases. */
function seedStay(opts: {
  netAmount: number;
  billingMode?: BookingRow["billingMode"];
  dailyPlans?: { date: string; mealPlan: "EP"; nightlyNet: number; focReason?: string }[];
}) {
  const propertyId = crypto.randomUUID();
  const prop = store.ensureDemoProperty(propertyId);
  prop.currentBusinessDate = DATE;
  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const folioId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId,
    propertyId,
    confirmationNo: `T-${bookingId.slice(0, 6)}`,
    status: "checked_in",
    guestId: null,
    guestName: "Test Guest",
    groupId: null,
    checkIn: "2026-12-23",
    checkOut: "2026-12-26",
    source: "walk_in",
    billingMode: opts.billingMode ?? "standard",
    lines: [
      {
        id: lineId,
        bookingId,
        roomTypeId: crypto.randomUUID(),
        ratePlanId: null,
        netAmount: opts.netAmount,
        mealPlan: "EP",
        roomId: null,
        ...(opts.dailyPlans ? { dailyPlans: opts.dailyPlans } : {}),
      },
    ],
  });
  store.folios.push({
    id: folioId,
    propertyId,
    bookingId,
    payerType: "guest",
    status: "open",
    balance: 0,
  });
  return { propertyId, bookingId, lineId, folioId };
}

type AuditAck = { postedNights: number };

async function runAudit(propertyId: string) {
  const fn = commandHandlers.get("night_audit.run");
  assert.ok(fn, "night_audit.run registered");
  return (await fn(
    { propertyId, idempotencyKey: crypto.randomUUID() },
    ctx(propertyId),
  )) as CommandResult<AuditAck>;
}

function roomLines(folioId: string) {
  return store.folioLines.filter(
    (l) => l.folioId === folioId && l.description === `Night audit room · ${DATE}`,
  );
}

describe("night_audit.run follows the per-night schedule", () => {
  it("posts the scheduled rate for tonight, not the line rate", async () => {
    const s = seedStay({
      netAmount: 4000,
      dailyPlans: [
        { date: "2026-12-23", mealPlan: "EP", nightlyNet: 4000 },
        { date: DATE, mealPlan: "EP", nightlyNet: 5500 },
      ],
    });
    const res = await runAudit(s.propertyId);
    assert.ok(res.ok);
    if (res.ok) assert.equal(res.data.postedNights, 1);
    const lines = roomLines(s.folioId);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.net, 5500);
  });

  it("skips a night marked free (Nu 0)", async () => {
    const s = seedStay({
      netAmount: 4000,
      dailyPlans: [{ date: DATE, mealPlan: "EP", nightlyNet: 0, focReason: "AC broken night 1" }],
    });
    const res = await runAudit(s.propertyId);
    assert.ok(res.ok);
    if (res.ok) assert.equal(res.data.postedNights, 0);
    assert.equal(roomLines(s.folioId).length, 0);
  });

  it("never charges the room on a room-FOC stay", async () => {
    const s = seedStay({ netAmount: 4000, billingMode: "room_foc" });
    const res = await runAudit(s.propertyId);
    assert.ok(res.ok);
    assert.equal(roomLines(s.folioId).length, 0);
  });

  it("skips a night the desk already posted", async () => {
    const s = seedStay({ netAmount: 4000 });
    store.folioLines.push({
      id: crypto.randomUUID(),
      folioId: s.folioId,
      propertyId: s.propertyId,
      description: `Room · Deluxe · ${DATE}`,
      net: 4000,
      sourceType: "room",
      sourceId: "pkg",
      idempotencyKey: crypto.randomUUID(),
    });
    const res = await runAudit(s.propertyId);
    assert.ok(res.ok);
    if (res.ok) assert.equal(res.data.postedNights, 0);
  });

  it("re-posts a night whose earlier audit line was reversed", async () => {
    const s = seedStay({ netAmount: 4000 });
    const first = await runAudit(s.propertyId);
    assert.ok(first.ok);
    const original = roomLines(s.folioId)[0];
    assert.ok(original);
    const voidFn = commandHandlers.get("finance.voidLineWithReversal");
    assert.ok(voidFn);
    const voided = (await voidFn(
      {
        propertyId: s.propertyId,
        folioId: s.folioId,
        lineId: original.id,
        reason: "wrong rate",
        managerPin: "246813",
        idempotencyKey: crypto.randomUUID(),
      },
      ctx(s.propertyId),
    )) as CommandResult<unknown>;
    assert.equal(voided.ok, true);

    /* Re-open the same business date (as after a day-close correction) and audit again. */
    store.auditRuns = store.auditRuns.filter((a) => a.propertyId !== s.propertyId);
    store.ensureDemoProperty(s.propertyId).currentBusinessDate = DATE;
    const again = await runAudit(s.propertyId);
    assert.ok(again.ok, again.ok ? "" : again.error);
    if (again.ok) assert.equal(again.data.postedNights, 1);
    assert.equal(roomLines(s.folioId).length, 2);
    const balance = store.folios.find((f) => f.id === s.folioId)?.balance ?? 0;
    assert.equal(balance, original.totalAmount);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { findReversalOf, isReversalLine } from "../platform/folio-lines.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import type { RebillResult } from "./stay-rebill.js";
import "./wave-c.js";
import "./stay-rebill.js";

function ctx(propertyId: string, role = "gm"): CommandContext {
  return {
    actor: { staffId: "staff-1", role, propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

/** 2-night in-house stay (Dec 23–25) with the desk package already posted at check-in. */
function seedInHouse(
  opts: { source?: string; billingMode?: "standard" | "room_foc"; checkOut?: string } = {},
) {
  const propertyId = crypto.randomUUID();
  const prop = store.ensureDemoProperty(propertyId);
  prop.currentBusinessDate = "2026-12-24";
  const roomTypeId = crypto.randomUUID();
  const suiteTypeId = crypto.randomUUID();
  store.roomTypes.push(
    { id: roomTypeId, propertyId, code: "DLX", name: "Deluxe", baseOccupancy: 2 },
    { id: suiteTypeId, propertyId, code: "STE", name: "Suite", baseOccupancy: 2 },
  );
  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  const folioId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId,
    propertyId,
    confirmationNo: `R-${bookingId.slice(0, 6)}`,
    status: "checked_in",
    guestId: null,
    guestName: "Guest",
    groupId: null,
    checkIn: "2026-12-23",
    checkOut: opts.checkOut ?? "2026-12-25",
    source: opts.source ?? "walk_in",
    billingMode: opts.billingMode ?? "standard",
    lines: [
      {
        id: lineId,
        bookingId,
        roomTypeId,
        ratePlanId: null,
        netAmount: 4000,
        mealPlan: "MAP",
        roomId: null,
      },
    ],
  });
  store.folios.push({ id: folioId, propertyId, bookingId, payerType: "guest", status: "open", balance: 0 });
  return { propertyId, bookingId, lineId, folioId, suiteTypeId };
}

async function charge(s: { propertyId: string; folioId: string }, description: string, net: number, kind: string) {
  const fn = commandHandlers.get("finance.postCharge")!;
  const res = (await fn(
    { propertyId: s.propertyId, folioId: s.folioId, description, netAmount: net, kind, idempotencyKey: crypto.randomUUID() },
    ctx(s.propertyId),
  )) as CommandResult<{ id: string; totalAmount: number }>;
  assert.ok(res.ok);
  return res;
}

async function postPackage(s: { propertyId: string; folioId: string }) {
  for (const d of ["2026-12-23", "2026-12-24"]) {
    await charge(s, `Room · Deluxe · ${d}`, 4000, "room");
    await charge(s, `MAP meal plan · ${d}`, 1900, "fb");
  }
}

async function rebill(
  s: { propertyId: string; bookingId: string },
  nights: Record<string, unknown>[],
  key = crypto.randomUUID(),
  role = "gm",
) {
  const fn = commandHandlers.get("stay.rebillNights");
  assert.ok(fn, "stay.rebillNights registered");
  return (await fn(
    { propertyId: s.propertyId, bookingId: s.bookingId, reason: "Mid-stay change", nights, idempotencyKey: key },
    ctx(s.propertyId, role),
  )) as CommandResult<RebillResult>;
}

function activeLines(folioId: string) {
  return store.folioLines.filter(
    (l) => l.folioId === folioId && !isReversalLine(l) && !findReversalOf(store.folioLines, l),
  );
}

function balance(folioId: string) {
  return store.folios.find((f) => f.id === folioId)!.balance;
}

const night = (date: string, nightlyNet: number, extra: Record<string, unknown> = {}) => ({
  date,
  mealPlan: "MAP",
  nightlyNet,
  mealNet: 1900,
  ...extra,
});

describe("stay.rebillNights", () => {
  it("changes only night 2 when the rate goes up from night 2", async () => {
    const s = seedInHouse();
    await postPackage(s);
    const before = balance(s.folioId);
    const res = await rebill(s, [night("2026-12-23", 4000), night("2026-12-24", 6000)]);
    assert.ok(res.ok, res.ok ? "" : res.error);
    if (!res.ok) return;
    assert.deepEqual(res.data.changedDates, ["2026-12-24"]);
    assert.equal(res.data.reversed.length, 1);
    assert.equal(res.data.posted.length, 1);
    const rooms = activeLines(s.folioId).filter((l) => l.description.startsWith("Room · "));
    assert.deepEqual(rooms.map((l) => l.net).sort(), [4000, 6000]);
    assert.ok(balance(s.folioId) > before);
    const plans = store.bookings.find((b) => b.id === s.bookingId)!.lines[0]!.dailyPlans;
    assert.equal(plans?.find((p) => p.date === "2026-12-24")?.nightlyNet, 6000);
  });

  it("makes night 1 free (FOC) with a reason and keeps night 2 charged", async () => {
    const s = seedInHouse();
    await postPackage(s);
    const res = await rebill(s, [
      night("2026-12-23", 4000, { focReason: "No hot water night 1" }),
      night("2026-12-24", 4000),
    ]);
    assert.ok(res.ok);
    const rooms = activeLines(s.folioId).filter((l) => l.description.startsWith("Room · "));
    assert.deepEqual(rooms.map((l) => l.description), ["Room · Deluxe · 2026-12-24"]);
    const meals = activeLines(s.folioId).filter((l) => l.description.includes("meal plan"));
    assert.equal(meals.length, 2, "meals still charged on the free night");
    const plan = store.bookings.find((b) => b.id === s.bookingId)!.lines[0]!.dailyPlans?.[0];
    assert.equal(plan?.nightlyNet, 0);
    assert.equal(plan?.focReason, "No hot water night 1");
  });

  it("re-bills a night as the new room type from a date (upgrade)", async () => {
    const s = seedInHouse();
    await postPackage(s);
    const res = await rebill(s, [
      night("2026-12-23", 4000),
      night("2026-12-24", 7000, { roomTypeId: s.suiteTypeId }),
    ]);
    assert.ok(res.ok);
    const rooms = activeLines(s.folioId).filter((l) => l.description.startsWith("Room · "));
    assert.ok(rooms.some((l) => l.description === "Room · Suite · 2026-12-24" && l.net === 7000));
    assert.ok(rooms.some((l) => l.description === "Room · Deluxe · 2026-12-23"));
  });

  it("is a no-op on retry with the same key and on an unchanged schedule", async () => {
    const s = seedInHouse();
    await postPackage(s);
    const key = crypto.randomUUID();
    const nights = [night("2026-12-23", 4000), night("2026-12-24", 5000)];
    const first = await rebill(s, nights, key);
    assert.ok(first.ok);
    const after = balance(s.folioId);
    const lineCount = store.folioLines.filter((l) => l.folioId === s.folioId).length;
    const again = await rebill(s, nights, key);
    assert.ok(again.ok);
    if (again.ok) assert.equal(again.data.changedDates.length, 0);
    assert.equal(balance(s.folioId), after);
    assert.equal(store.folioLines.filter((l) => l.folioId === s.folioId).length, lineCount);
  });

  it("never charges the room on a room-FOC stay but keeps meals", async () => {
    const s = seedInHouse({ billingMode: "room_foc" });
    for (const d of ["2026-12-23", "2026-12-24"]) await charge(s, `MAP meal plan · ${d}`, 1900, "fb");
    const res = await rebill(s, [night("2026-12-23", 4000), night("2026-12-24", 4000)]);
    assert.ok(res.ok);
    assert.equal(activeLines(s.folioId).filter((l) => l.description.startsWith("Room · ")).length, 0);
    assert.equal(activeLines(s.folioId).filter((l) => l.description.includes("meal plan")).length, 2);
  });

  it("rejects a schedule that misses a night or strays outside the stay", async () => {
    const s = seedInHouse();
    const missing = await rebill(s, [night("2026-12-23", 4000)]);
    assert.equal(missing.ok, false);
    const outside = await rebill(s, [night("2026-12-23", 4000), night("2026-12-24", 4000), night("2026-12-25", 4000)]);
    assert.equal(outside.ok, false);
  });

  it("refuses staff without finance write", async () => {
    const s = seedInHouse();
    const res = await rebill(s, [night("2026-12-23", 4000), night("2026-12-24", 4000)], crypto.randomUUID(), "housekeeping");
    assert.equal(res.ok, false);
  });

  it("early departure: keeps night 1, reverses unused nights, posts the fee, frees the room", async () => {
    const s = seedInHouse({ checkOut: "2026-12-26" });
    for (const d of ["2026-12-23", "2026-12-24", "2026-12-25"]) {
      await charge(s, `Room · Deluxe · ${d}`, 4000, "room");
      await charge(s, `MAP meal plan · ${d}`, 1900, "fb");
    }
    const roomId = crypto.randomUUID();
    for (const d of ["2026-12-23", "2026-12-24", "2026-12-25"]) {
      store.assignments.push({
        id: crypto.randomUUID(),
        propertyId: s.propertyId,
        bookingLineId: s.lineId,
        bookingId: s.bookingId,
        roomId,
        stayDate: d,
        active: true,
      });
    }
    const fn = commandHandlers.get("reservations.earlyDeparture");
    assert.ok(fn, "reservations.earlyDeparture registered");
    const res = (await fn(
      {
        propertyId: s.propertyId,
        bookingId: s.bookingId,
        reason: "Family emergency",
        nights: [night("2026-12-23", 4000)],
        feeNet: 1000,
        idempotencyKey: crypto.randomUUID(),
      },
      ctx(s.propertyId),
    )) as CommandResult<RebillResult>;
    assert.ok(res.ok, res.ok ? "" : res.error);
    if (!res.ok) return;
    assert.equal(res.data.checkOut, "2026-12-24");
    assert.deepEqual(res.data.changedDates, ["2026-12-24", "2026-12-25"]);
    const active = activeLines(s.folioId);
    assert.deepEqual(
      active.filter((l) => l.description.startsWith("Room · ")).map((l) => l.description),
      ["Room · Deluxe · 2026-12-23"],
    );
    assert.equal(active.filter((l) => l.description.includes("meal plan")).length, 1);
    const fee = active.find((l) => l.sourceType === "fee_early_departure");
    assert.equal(fee?.net, 1000);
    const booking = store.bookings.find((b) => b.id === s.bookingId)!;
    assert.equal(booking.checkOut, "2026-12-24");
    assert.equal(
      store.assignments.filter((a) => a.bookingLineId === s.lineId && a.active).map((a) => a.stayDate).join(),
      "2026-12-23",
    );
  });

  it("early departure refuses a stay that is not in-house or already ends today", async () => {
    const s = seedInHouse({ checkOut: "2026-12-24" });
    const fn = commandHandlers.get("reservations.earlyDeparture")!;
    const res = (await fn(
      {
        propertyId: s.propertyId,
        bookingId: s.bookingId,
        reason: "Leaving",
        nights: [night("2026-12-23", 4000)],
        idempotencyKey: crypto.randomUUID(),
      },
      ctx(s.propertyId),
    )) as CommandResult<RebillResult>;
    assert.equal(res.ok, false);
    store.bookings.find((b) => b.id === s.bookingId)!.status = "confirmed";
    const pre = (await fn(
      {
        propertyId: s.propertyId,
        bookingId: s.bookingId,
        reason: "Leaving",
        nights: [night("2026-12-23", 4000)],
        idempotencyKey: crypto.randomUUID(),
      },
      ctx(s.propertyId),
    )) as CommandResult<RebillResult>;
    assert.equal(pre.ok, false);
  });

  it("only saves the schedule before check-in (no folio lines)", async () => {
    const s = seedInHouse();
    store.bookings.find((b) => b.id === s.bookingId)!.status = "confirmed";
    const res = await rebill(s, [night("2026-12-23", 4500), night("2026-12-24", 4500)]);
    assert.ok(res.ok);
    if (res.ok) {
      assert.equal(res.data.posted.length, 0);
      assert.equal(res.data.dailyPlans.length, 2);
    }
    assert.equal(store.folioLines.filter((l) => l.folioId === s.folioId).length, 0);
  });
});

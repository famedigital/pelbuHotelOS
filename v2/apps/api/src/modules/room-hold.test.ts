import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-b.js";

function ctx(propertyId: string, staffId: string): CommandContext {
  return {
    actor: { staffId, role: "gm", propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

function seed() {
  const propertyId = crypto.randomUUID();
  store.ensureDemoProperty(propertyId).currentBusinessDate = "2026-12-24";
  const dlx = crypto.randomUUID();
  const roomId = crypto.randomUUID();
  store.rooms.push({
    id: roomId,
    propertyId,
    roomTypeId: dlx,
    number: "204",
    floor: "2",
    hkStatus: "clean",
  });
  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId,
    propertyId,
    confirmationNo: `R-${bookingId.slice(0, 6)}`,
    status: "confirmed",
    guestId: null,
    guestName: "Guest",
    groupId: null,
    checkIn: "2026-12-26",
    checkOut: "2026-12-28",
    source: "walk_in",
    billingMode: "standard",
    lines: [
      {
        id: lineId,
        bookingId,
        roomTypeId: dlx,
        ratePlanId: null,
        netAmount: 4000,
        mealPlan: "MAP",
        roomId: null,
      },
    ],
  });
  return { propertyId, roomId, lineId };
}

async function run(name: string, input: Record<string, unknown>, staffId: string, propertyId: string) {
  const fn = commandHandlers.get(name)!;
  return (await fn(input, ctx(propertyId, staffId))) as CommandResult<Record<string, unknown>>;
}

describe("stayview room holds", () => {
  it("lets the first staff hold a room and refuses the second", async () => {
    const s = seed();
    const dates = ["2026-12-26", "2026-12-27"];
    const first = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: dates,
        holdToken: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(first.ok, true);
    const second = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: dates,
        holdToken: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-b",
      s.propertyId,
    );
    assert.equal(second.ok, false);
    if (!second.ok) assert.match(second.error, /just taken/);
  });

  it("refuses a second hold from the same staff on another desk session", async () => {
    const s = seed();
    const dates = ["2026-12-26", "2026-12-27"];
    const firstToken = crypto.randomUUID();
    const first = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: dates,
        holdToken: firstToken,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(first.ok, true);
    const second = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: dates,
        holdToken: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(second.ok, false);
    if (!second.ok) assert.match(second.error, /just taken/);
    const renew = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: dates,
        holdToken: firstToken,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(renew.ok, true);
  });

  it("refuses assign by another desk while the hold is live, then allows the holding token", async () => {
    const s = seed();
    const dates = ["2026-12-26", "2026-12-27"];
    const holdToken = crypto.randomUUID();
    const held = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: dates,
        holdToken,
        bookingLineId: s.lineId,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(held.ok, true);
    const blocked = await run(
      "stayview.assignRooms",
      {
        propertyId: s.propertyId,
        bookingLineId: s.lineId,
        roomId: s.roomId,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-b",
      s.propertyId,
    );
    assert.equal(blocked.ok, false);
    const sameStaffOtherDesk = await run(
      "stayview.assignRooms",
      {
        propertyId: s.propertyId,
        bookingLineId: s.lineId,
        roomId: s.roomId,
        holdToken: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(sameStaffOtherDesk.ok, false);
    const assigned = await run(
      "stayview.assignRooms",
      {
        propertyId: s.propertyId,
        bookingLineId: s.lineId,
        roomId: s.roomId,
        holdToken,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(assigned.ok, true);
  });

  it("lets the first assign win and refuses a second assign of the same room-night", async () => {
    const s = seed();
    const otherBookingId = crypto.randomUUID();
    const otherLineId = crypto.randomUUID();
    store.bookings.push({
      id: otherBookingId,
      propertyId: s.propertyId,
      confirmationNo: `R-${otherBookingId.slice(0, 6)}`,
      status: "confirmed",
      guestId: null,
      guestName: "Guest 2",
      groupId: null,
      checkIn: "2026-12-26",
      checkOut: "2026-12-28",
      source: "walk_in",
      billingMode: "standard",
      lines: [
        {
          id: otherLineId,
          bookingId: otherBookingId,
          roomTypeId: store.rooms.find((r) => r.id === s.roomId)!.roomTypeId,
          ratePlanId: null,
          netAmount: 4000,
          mealPlan: "MAP",
          roomId: null,
        },
      ],
    });
    const first = await run(
      "stayview.assignRooms",
      {
        propertyId: s.propertyId,
        bookingLineId: s.lineId,
        roomId: s.roomId,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-a",
      s.propertyId,
    );
    assert.equal(first.ok, true);
    const second = await run(
      "stayview.assignRooms",
      {
        propertyId: s.propertyId,
        bookingLineId: otherLineId,
        roomId: s.roomId,
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-b",
      s.propertyId,
    );
    assert.equal(second.ok, false);
    if (!second.ok) assert.match(second.error, /already assigned|just taken/);
  });

  it("returns the room after the hold expires", async () => {
    const s = seed();
    store.roomHolds.push({
      id: crypto.randomUUID(),
      propertyId: s.propertyId,
      roomId: s.roomId,
      stayDate: "2026-12-26",
      staffId: "staff-a",
      holdToken: crypto.randomUUID(),
      bookingLineId: null,
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const second = await run(
      "stayview.holdRoom",
      {
        propertyId: s.propertyId,
        roomId: s.roomId,
        stayDates: ["2026-12-26", "2026-12-27"],
        holdToken: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
      },
      "staff-b",
      s.propertyId,
    );
    assert.equal(second.ok, true);
  });
});

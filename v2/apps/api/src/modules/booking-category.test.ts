import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-b.js";

const PROPERTY = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const TYPE_DOUBLE = "66666666-6666-4666-8666-666666666661";
const TYPE_SUITE = "66666666-6666-4666-8666-666666666662";
const TYPE_FOREIGN = "77777777-7777-4777-8777-777777777771";
const ROOM_SUITE = "88888888-8888-4888-8888-888888888881";

function ctx(): CommandContext {
  return {
    actor: { staffId: "staff-1", role: "fo", propertyId: PROPERTY, tenantId: PROPERTY },
    emit: () => undefined,
    audit: () => undefined,
  };
}

async function changeCategory(bookingId: string, lineId: string, roomTypeId: string) {
  const fn = commandHandlers.get("reservations.updateBookingLine");
  assert.ok(fn, "reservations.updateBookingLine registered");
  return (await fn(
    { propertyId: PROPERTY, bookingId, lineId, roomTypeId, idempotencyKey: crypto.randomUUID() },
    ctx(),
  )) as CommandResult<{ roomTypeId: string }>;
}

function seedBooking(opts: { status?: string; roomTypeId?: string; roomId?: string | null } = {}) {
  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId,
    propertyId: PROPERTY,
    confirmationNo: `LR-TEST-${store.bookings.length + 1}`,
    status: opts.status ?? "confirmed",
    guestId: null,
    guestName: "Deyor batch-13 #2",
    agentId: null,
    groupId: null,
    checkIn: "2027-01-10",
    checkOut: "2027-01-12",
    source: "desk",
    agencyName: null,
    billingMode: "standard",
    lines: [
      {
        id: lineId,
        bookingId,
        roomTypeId: opts.roomTypeId ?? TYPE_FOREIGN,
        ratePlanId: null,
        netAmount: 3000,
        mealPlan: "MAP",
        roomId: opts.roomId ?? null,
      },
    ],
  });
  return { bookingId, lineId };
}

describe("reservations.updateBookingLine · room category (memory path)", () => {
  beforeEach(() => {
    store.bookings = [];
    store.roomTypes = [
      { id: TYPE_DOUBLE, propertyId: PROPERTY, code: "deluxe_doubl", name: "Deluxe Double", baseOccupancy: 2 },
      { id: TYPE_SUITE, propertyId: PROPERTY, code: "suite", name: "Suite", baseOccupancy: 2 },
      { id: TYPE_FOREIGN, propertyId: OTHER, code: "deluxe_queen", name: "Deluxe Queen", baseOccupancy: 2 },
    ];
    store.rooms = [
      { id: ROOM_SUITE, propertyId: PROPERTY, roomTypeId: TYPE_SUITE, number: "301", floor: "3", hkStatus: "clean" },
    ];
    store.ensureDemoProperty(PROPERTY);
  });

  it("moves a line off another hotel's category onto this hotel's", async () => {
    const { bookingId, lineId } = seedBooking();
    const res = await changeCategory(bookingId, lineId, TYPE_DOUBLE);
    assert.ok(res.ok, res.ok ? "" : res.error);
    assert.equal(store.bookings[0]?.lines[0]?.roomTypeId, TYPE_DOUBLE);
  });

  it("refuses a category owned by another property and leaves the line unchanged", async () => {
    const { bookingId, lineId } = seedBooking({ roomTypeId: TYPE_DOUBLE });
    const res = await changeCategory(bookingId, lineId, TYPE_FOREIGN);
    assert.equal(res.ok, false);
    assert.equal(store.bookings[0]?.lines[0]?.roomTypeId, TYPE_DOUBLE);
  });

  it("refuses while an assigned room is a different category", async () => {
    const { bookingId, lineId } = seedBooking({ roomTypeId: TYPE_SUITE, roomId: ROOM_SUITE });
    const res = await changeCategory(bookingId, lineId, TYPE_DOUBLE);
    assert.equal(res.ok, false);
    if (!res.ok) assert.match(res.error, /unassign/i);
    assert.equal(store.bookings[0]?.lines[0]?.roomTypeId, TYPE_SUITE);
  });

  it("refuses after check-in", async () => {
    const { bookingId, lineId } = seedBooking({ status: "checked_in" });
    const res = await changeCategory(bookingId, lineId, TYPE_DOUBLE);
    assert.equal(res.ok, false);
    assert.equal(store.bookings[0]?.lines[0]?.roomTypeId, TYPE_FOREIGN);
  });
});

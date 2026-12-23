import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bookingLinesNeedingRoomNight,
  nightAuditRoomIdempotencyKey,
  roomNightNetForDate,
  scheduledRoomNet,
} from "./night-audit-room.js";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const folios = new Set(["guest", "agent"]);

describe("roomNightNetForDate", () => {
  it("counts a desk package night on the agency folio (the double-charge case)", () => {
    const net = roomNightNetForDate(
      [{ folioId: "agent", description: "Room · Deluxe Twin · 2026-11-11", net: 5400 }],
      folios,
      "2026-11-11",
    );
    assert.equal(net, 5400);
    assert.deepEqual(bookingLinesNeedingRoomNight([{ id: "l1", netAmount: 5090.91 }], net), []);
  });

  it("nets reversals so a voided package night is charged again", () => {
    const net = roomNightNetForDate(
      [
        { folioId: "guest", description: "Room · Deluxe Twin · 2026-11-11", net: 5400 },
        { folioId: "guest", description: "Reversal · Room · Deluxe Twin · 2026-11-11 · Package rebuild", net: -5400 },
      ],
      folios,
      "2026-11-11",
    );
    assert.equal(net, 0);
    assert.equal(bookingLinesNeedingRoomNight([{ id: "l1", netAmount: 5090.91 }], net).length, 1);
  });

  it("ignores other dates, meals, other bookings' folios", () => {
    const net = roomNightNetForDate(
      [
        { folioId: "guest", description: "Room · Deluxe Twin · 2026-11-12", net: 5400 },
        { folioId: "guest", description: "Meal plan MAP · 2026-11-11", net: 1900 },
        { folioId: "other", description: "Night audit room · 2026-11-11", net: 5090.91 },
      ],
      folios,
      "2026-11-11",
    );
    assert.equal(net, 0);
  });

  it("covers one booking line per posted night on multi-room bookings", () => {
    const lines = [
      { id: "a", netAmount: 4000 },
      { id: "b", netAmount: 4000 },
    ];
    assert.deepEqual(bookingLinesNeedingRoomNight(lines, 4000).map((l) => l.id), ["b"]);
    assert.deepEqual(bookingLinesNeedingRoomNight(lines, 0).map((l) => l.id), ["a", "b"]);
    assert.deepEqual(bookingLinesNeedingRoomNight([{ id: "z", netAmount: 0 }], 0), []);
  });
});

describe("nightAuditRoomIdempotencyKey", () => {
  it("is stable per line and date and distinct otherwise", () => {
    const k = nightAuditRoomIdempotencyKey("line-1", "2026-11-11");
    assert.match(k, UUID_V4);
    assert.equal(k, nightAuditRoomIdempotencyKey("line-1", "2026-11-11"));
    assert.notEqual(k, nightAuditRoomIdempotencyKey("line-1", "2026-11-12"));
    assert.notEqual(k, nightAuditRoomIdempotencyKey("line-2", "2026-11-11"));
  });

  it("keeps generation 0 identical to the legacy key and gives each generation its own", () => {
    const k0 = nightAuditRoomIdempotencyKey("line-1", "2026-11-11");
    assert.equal(nightAuditRoomIdempotencyKey("line-1", "2026-11-11", 0), k0);
    const k1 = nightAuditRoomIdempotencyKey("line-1", "2026-11-11", 1);
    assert.match(k1, UUID_V4);
    assert.notEqual(k1, k0);
    assert.notEqual(k1, nightAuditRoomIdempotencyKey("line-1", "2026-11-11", 2));
  });
});

describe("scheduledRoomNet", () => {
  const line = {
    netAmount: 4000,
    dailyPlans: [
      { date: "2026-12-24", nightlyNet: 0 },
      { date: "2026-12-25", nightlyNet: 5500 },
    ],
  };

  it("uses the saved night plan over the line rate", () => {
    assert.equal(scheduledRoomNet(line, "2026-12-24", "standard"), 0);
    assert.equal(scheduledRoomNet(line, "2026-12-25", "standard"), 5500);
  });

  it("falls back to the line rate for nights without a plan", () => {
    assert.equal(scheduledRoomNet(line, "2026-12-26", "standard"), 4000);
    assert.equal(scheduledRoomNet({ netAmount: null }, "2026-12-26", undefined), 0);
  });

  it("skips a free (FOC) night even when the plan keeps its rate", () => {
    const foc = {
      netAmount: 4000,
      dailyPlans: [{ date: "2026-12-24", nightlyNet: 4000, focReason: "AC broken" }],
    };
    assert.equal(scheduledRoomNet(foc, "2026-12-24", "standard"), 0);
  });

  it("never charges the room on FOC, room-FOC or no-bill stays", () => {
    for (const mode of ["complementary", "room_foc", "no_bill"]) {
      assert.equal(scheduledRoomNet(line, "2026-12-25", mode), 0);
    }
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roomAvailableForNights } from "./room-availability.js";

const nights = ["2026-12-24", "2026-12-25"];
const nowMs = Date.parse("2026-12-24T04:00:00.000Z");
const ownToken = "11111111-1111-4111-8111-111111111111";
const otherToken = "22222222-2222-4222-8222-222222222222";

function base() {
  return {
    roomId: "r204",
    ooo: false,
    nights,
    blocks: [] as { roomId: string; fromDate: string; toDate: string; releasedAt?: string | null }[],
    assignments: [] as { roomId: string; stayDate: string; active: boolean; bookingLineId?: string }[],
    holds: [] as {
      roomId: string;
      stayDate: string;
      staffId: string;
      holdToken: string;
      expiresAt: string;
      releasedAt?: string | null;
    }[],
    holderHoldTokens: [ownToken],
    nowMs,
  };
}

describe("roomAvailableForNights", () => {
  it("offers a free room for the stay dates", () => {
    assert.equal(roomAvailableForNights(base()), true);
  });

  it("hides a room assigned on any stay night, including a future date", () => {
    const input = base();
    input.assignments = [{ roomId: "r204", stayDate: "2026-12-25", active: true, bookingLineId: "other" }];
    assert.equal(roomAvailableForNights(input), false);
  });

  it("keeps a room free tonight when the clash is outside the stay dates", () => {
    const input = base();
    input.assignments = [{ roomId: "r204", stayDate: "2026-12-30", active: true, bookingLineId: "other" }];
    assert.equal(roomAvailableForNights(input), true);
  });

  it("hides a room held by another desk until the hold expires", () => {
    const input = base();
    input.holds = [
      {
        roomId: "r204",
        stayDate: "2026-12-24",
        staffId: "staff-b",
        holdToken: otherToken,
        expiresAt: "2026-12-24T04:03:00.000Z",
      },
    ];
    assert.equal(roomAvailableForNights(input), false);
    input.holds[0]!.expiresAt = "2026-12-24T03:59:00.000Z";
    assert.equal(roomAvailableForNights(input), true);
  });

  it("hides a room held by the same staff on another desk session", () => {
    const input = base();
    input.holderHoldTokens = [];
    input.holds = [
      {
        roomId: "r204",
        stayDate: "2026-12-24",
        staffId: "staff-a",
        holdToken: otherToken,
        expiresAt: "2026-12-24T04:03:00.000Z",
      },
    ];
    assert.equal(roomAvailableForNights(input), false);
  });

  it("lets the holding desk still see its own hold", () => {
    const input = base();
    input.holds = [
      {
        roomId: "r204",
        stayDate: "2026-12-24",
        staffId: "staff-a",
        holdToken: ownToken,
        expiresAt: "2026-12-24T04:03:00.000Z",
      },
    ];
    assert.equal(roomAvailableForNights(input), true);
  });

  it("hides out-of-order and blocked rooms", () => {
    const ooo = base();
    ooo.ooo = true;
    assert.equal(roomAvailableForNights(ooo), false);
    const blocked = base();
    blocked.blocks = [{ roomId: "r204", fromDate: "2026-12-24", toDate: "2026-12-26" }];
    assert.equal(roomAvailableForNights(blocked), false);
  });
});

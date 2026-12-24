import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roomAvailableForNights } from "@hos-v2/domain";

const nights = ["2026-12-26", "2026-12-27"];
const nowMs = Date.parse("2026-12-24T04:00:00.000Z");
const ownToken = "11111111-1111-4111-8111-111111111111";
const otherToken = "22222222-2222-4222-8222-222222222222";

describe("desk room availability", () => {
  it("does not treat tonight's occupied flag as the stay-date rule", () => {
    assert.equal(
      roomAvailableForNights({
        roomId: "rm-204",
        ooo: false,
        nights,
        blocks: [],
        assignments: [{ roomId: "rm-204", stayDate: "2026-12-24", active: true, bookingLineId: "tonight" }],
        holds: [],
        holderHoldTokens: [ownToken],
        nowMs,
      }),
      true,
    );
  });

  it("hides a room held by another desk session", () => {
    assert.equal(
      roomAvailableForNights({
        roomId: "rm-204",
        ooo: false,
        nights,
        blocks: [],
        assignments: [],
        holds: [
          {
            roomId: "rm-204",
            stayDate: "2026-12-26",
            staffId: "staff-b",
            holdToken: otherToken,
            expiresAt: "2026-12-24T04:03:00.000Z",
          },
        ],
        holderHoldTokens: [ownToken],
        nowMs,
      }),
      false,
    );
  });

  it("hides a room the same staff held on another device", () => {
    assert.equal(
      roomAvailableForNights({
        roomId: "rm-204",
        ooo: false,
        nights,
        blocks: [],
        assignments: [],
        holds: [
          {
            roomId: "rm-204",
            stayDate: "2026-12-26",
            staffId: "staff-a",
            holdToken: otherToken,
            expiresAt: "2026-12-24T04:03:00.000Z",
          },
        ],
        holderHoldTokens: [],
        nowMs,
      }),
      false,
    );
  });
});

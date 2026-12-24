import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roomAvailableForNights } from "@hos-v2/domain";

const nights = ["2026-12-26", "2026-12-27"];
const nowMs = Date.parse("2026-12-24T04:00:00.000Z");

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
        holderStaffId: "staff-a",
        nowMs,
      }),
      true,
    );
  });

  it("hides a room held by another staff member", () => {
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
            expiresAt: "2026-12-24T04:03:00.000Z",
          },
        ],
        holderStaffId: "staff-a",
        nowMs,
      }),
      false,
    );
  });
});

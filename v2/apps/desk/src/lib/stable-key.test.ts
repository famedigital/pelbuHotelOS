import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stableUuid } from "./stable-key";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("stableUuid", () => {
  it("is deterministic and v4-shaped", () => {
    const k = stableUuid("night:b1:room:2026-12-23:180000");
    assert.match(k, UUID_V4);
    assert.equal(k, stableUuid("night:b1:room:2026-12-23:180000"));
  });

  it("differs when only the tail differs (prefix-truncation regression)", () => {
    const booking = "3f2a9c10-0000-4000-8000-000000000001";
    const keys = new Set([
      stableUuid(`night:${booking}:room:2026-12-23:180000`),
      stableUuid(`night:${booking}:room:2026-12-24:180000`),
      stableUuid(`night:${booking}:fb:2026-12-23:90000`),
      stableUuid(`cmd:deposit:${booking}:500000`),
      stableUuid("cmd:deposit:another-booking:500000"),
      stableUuid("cmd:charge:b1:minibar:Laundry:45000"),
      stableUuid("cmd:charge:b2:minibar:Laundry:45000"),
    ]);
    assert.equal(keys.size, 7);
  });

  it("has no collisions across many nights and bookings", () => {
    const seen = new Set<string>();
    for (let b = 0; b < 200; b += 1) {
      for (let d = 1; d <= 30; d += 1) {
        seen.add(stableUuid(`night:booking-${b}:room:2026-12-${String(d).padStart(2, "0")}:0`));
      }
    }
    assert.equal(seen.size, 6000);
  });
});

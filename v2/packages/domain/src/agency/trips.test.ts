import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertContiguousTripDays,
  expandTripCalendarDays,
  formatTripCode,
} from "./trips.js";

describe("agency trips", () => {
  it("expand_trip_days_three_contiguous", () => {
    const days = expandTripCalendarDays("2026-12-01", 3);
    assert.deepEqual(days, [
      { dayIndex: 0, date: "2026-12-01" },
      { dayIndex: 1, date: "2026-12-02" },
      { dayIndex: 2, date: "2026-12-03" },
    ]);
  });

  it("expand_trip_days_rejects_bad_count", () => {
    assert.throws(() => expandTripCalendarDays("2026-12-01", 0), /INVALID_DAY_COUNT/);
    assert.throws(() => expandTripCalendarDays("2026-12-01", 31), /INVALID_DAY_COUNT/);
  });

  it("assert_contiguous_happy", () => {
    assertContiguousTripDays(expandTripCalendarDays("2026-01-30", 3));
  });

  it("assert_contiguous_rejects_gap", () => {
    assert.throws(
      () =>
        assertContiguousTripDays([
          { dayIndex: 0, date: "2026-12-01" },
          { dayIndex: 2, date: "2026-12-03" },
        ]),
      /NON_CONTIGUOUS/,
    );
  });

  it("format_trip_code", () => {
    assert.equal(formatTripCode(2026, 7), "TRP-2026-0007");
  });
});

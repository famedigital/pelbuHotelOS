import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { earlyDeparturePlan, moveFromDatePlan, stayNights } from "./mid-stay.js";

describe("mid-stay laws", () => {
  it("lists stay nights across a month end", () => {
    assert.deepEqual(stayNights("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01"]);
    assert.deepEqual(stayNights("2026-12-23", "2026-12-23"), []);
  });

  it("early departure after night 1 of 3 drops nights 2 and 3", () => {
    const p = earlyDeparturePlan("2026-12-23", "2026-12-26", "2026-12-24");
    assert.ok(p.ok);
    if (!p.ok) return;
    assert.equal(p.checkOut, "2026-12-24");
    assert.deepEqual(p.keptNights, ["2026-12-23"]);
    assert.deepEqual(p.unusedNights, ["2026-12-24", "2026-12-25"]);
  });

  it("early departure on arrival day still bills night 1", () => {
    const p = earlyDeparturePlan("2026-12-23", "2026-12-25", "2026-12-23");
    assert.ok(p.ok);
    if (p.ok) assert.deepEqual(p.unusedNights, ["2026-12-24"]);
  });

  it("early departure refuses a stay that already ends today", () => {
    assert.equal(earlyDeparturePlan("2026-12-23", "2026-12-24", "2026-12-23").ok, false);
    assert.equal(earlyDeparturePlan("2026-12-23", "2026-12-25", "2026-12-25").ok, false);
  });

  it("move from night 2 keeps night 1 in the old room", () => {
    const p = moveFromDatePlan({
      checkIn: "2026-12-23",
      checkOut: "2026-12-26",
      businessDate: "2026-12-24",
      inHouse: true,
      fromDate: "2026-12-25",
    });
    assert.ok(p.ok);
    if (!p.ok) return;
    assert.deepEqual(p.keptNights, ["2026-12-23", "2026-12-24"]);
    assert.deepEqual(p.movedNights, ["2026-12-25"]);
  });

  it("in-house move without a date starts tonight; arrivals move the whole stay", () => {
    const inHouse = moveFromDatePlan({
      checkIn: "2026-12-23",
      checkOut: "2026-12-26",
      businessDate: "2026-12-24",
      inHouse: true,
    });
    assert.ok(inHouse.ok && inHouse.fromDate === "2026-12-24");
    const arrival = moveFromDatePlan({
      checkIn: "2026-12-23",
      checkOut: "2026-12-26",
      businessDate: "2026-12-20",
      inHouse: false,
    });
    assert.ok(arrival.ok && arrival.fromDate === "2026-12-23" && arrival.keptNights.length === 0);
  });

  it("move refuses a slept night or a date outside the stay", () => {
    const base = { checkIn: "2026-12-23", checkOut: "2026-12-26", businessDate: "2026-12-24", inHouse: true };
    assert.equal(moveFromDatePlan({ ...base, fromDate: "2026-12-23" }).ok, false);
    assert.equal(moveFromDatePlan({ ...base, fromDate: "2026-12-26" }).ok, false);
  });
});

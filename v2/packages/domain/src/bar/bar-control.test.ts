import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  barIssueNeedsManagerPin,
  barVarianceAlert,
  countedMl,
  expectedMlForWindow,
  sellQtyInBaseUnit,
  stockDisplay,
  varianceFor,
} from "./index.js";

describe("bar sale drain uses SKU pack sizes", () => {
  it("one 750 ml bottle sale drains 750 ml, not 1", () => {
    const r = sellQtyInBaseUnit({ sellSize: "bottle", qty: 1, bottleSizeMl: 750 });
    assert.deepEqual(r, { ok: true, baseQty: 750 });
  });

  it("one case of 12 × 750 ml drains 9000 ml", () => {
    const r = sellQtyInBaseUnit({ sellSize: "case", qty: 1, bottleSizeMl: 750, bottlesPerCase: 12 });
    assert.deepEqual(r, { ok: true, baseQty: 9000 });
  });

  it("case of beer (ea ledger) drains 24 bottles", () => {
    const r = sellQtyInBaseUnit({ sellSize: "case", qty: 1, bottlesPerCase: 24 });
    assert.deepEqual(r, { ok: true, baseQty: 24 });
  });

  it("case sale without case size fails closed", () => {
    const r = sellQtyInBaseUnit({ sellSize: "case", qty: 1, bottleSizeMl: 750 });
    assert.equal(r.ok, false);
  });
});

describe("countedMl (blind tenths count)", () => {
  it("1 carton × 12 + 3 bottles + open at 0.4 of 750 ml", () => {
    const r = countedMl({ sealedCartons: 1, fullBottles: 3, openTenths: [4], caseSize: 12, bottleMl: 750 });
    assert.deepEqual(r, { ok: true, baseQty: 15 * 750 + 300 });
  });

  it("two open bottles sum their tenths", () => {
    const r = countedMl({ sealedCartons: 0, fullBottles: 0, openTenths: [5, 2], bottleMl: 1000 });
    assert.deepEqual(r, { ok: true, baseQty: 700 });
  });

  it("beer counts whole units and rejects tenths", () => {
    assert.deepEqual(countedMl({ sealedCartons: 2, fullBottles: 5, openTenths: [], caseSize: 24 }), {
      ok: true,
      baseQty: 53,
    });
    assert.equal(countedMl({ sealedCartons: 0, fullBottles: 1, openTenths: [3] }).ok, false);
  });

  it("rejects bad tenths, negatives and cartons without case size", () => {
    assert.equal(countedMl({ sealedCartons: 0, fullBottles: 0, openTenths: [10], bottleMl: 750 }).ok, false);
    assert.equal(countedMl({ sealedCartons: -1, fullBottles: 0, openTenths: [], bottleMl: 750 }).ok, false);
    assert.equal(countedMl({ sealedCartons: 1, fullBottles: 0, openTenths: [], bottleMl: 750 }).ok, false);
  });
});

describe("expectedMlForWindow", () => {
  it("opening + received − sold − issued = expected (on-hand)", () => {
    const r = expectedMlForWindow({
      onHandNow: 6000,
      moves: [
        { kind: "receive", qtyDelta: 9000 },
        { kind: "sale", qtyDelta: -750 },
        { kind: "sale", qtyDelta: -60 },
        { kind: "issue", qtyDelta: -30 },
      ],
    });
    assert.equal(r.received, 9000);
    assert.equal(r.sold, 810);
    assert.equal(r.issued, 30);
    assert.equal(r.opening, 6000 - (9000 - 810 - 30));
    assert.equal(r.expected, 6000);
    assert.equal(r.opening + r.received - r.sold - r.issued + r.adjusted, r.expected);
  });
});

describe("varianceFor", () => {
  it("missing 90 ml at 30 ml peg, Nu 150/peg → −3 pegs, −Nu 450", () => {
    const v = varianceFor({
      countedMl: 2160,
      expectedMl: 2250,
      pourMl: 30,
      pegPriceNu: 150,
      costPerBase: 1.2,
      bottleMl: 750,
    });
    assert.equal(v.varianceMl, -90);
    assert.equal(v.variancePegs, -3);
    assert.equal(v.varianceNu, -450);
    assert.equal(v.varianceCostNu, -108);
  });

  it("beer bottles use bottle price, pegs null", () => {
    const v = varianceFor({ countedMl: 22, expectedMl: 24, bottlePriceNu: 250, costPerBase: 120 });
    assert.equal(v.variancePegs, null);
    assert.equal(v.varianceNu, -500);
    assert.equal(v.varianceCostNu, -240);
  });
});

describe("barVarianceAlert", () => {
  it("alerts on loss past pegs or Nu, never on overage", () => {
    assert.equal(barVarianceAlert({ varianceMl: -60, variancePegs: -2, varianceNu: -300 }), true);
    assert.equal(barVarianceAlert({ varianceMl: -30, variancePegs: -1, varianceNu: -150 }), false);
    assert.equal(barVarianceAlert({ varianceMl: -2, variancePegs: null, varianceNu: -500 }), true);
    assert.equal(barVarianceAlert({ varianceMl: 90, variancePegs: 3, varianceNu: 450 }), false);
  });
});

describe("stockDisplay", () => {
  it("splits ml on-hand into cartons, bottles, open pegs", () => {
    const d = stockDisplay({ onHand: 15 * 750 + 300, bottleMl: 750, caseSize: 12, pourMl: 30 });
    assert.equal(d.cartons, 1);
    assert.equal(d.bottles, 3);
    assert.equal(d.fullBottles, 15);
    assert.equal(d.openMl, 300);
    assert.equal(d.openPegs, 10);
    assert.equal(d.totalPegs, Math.floor((15 * 750 + 300) / 30));
    assert.equal(d.negative, false);
  });

  it("flags oversold (negative) ledger", () => {
    const d = stockDisplay({ onHand: -30, bottleMl: 750 });
    assert.equal(d.negative, true);
    assert.equal(d.fullBottles, 0);
  });
});

describe("issue reasons", () => {
  it("staff drink and comp need a manager PIN; spillage does not", () => {
    assert.equal(barIssueNeedsManagerPin("staff_drink"), true);
    assert.equal(barIssueNeedsManagerPin("comp_guest"), true);
    assert.equal(barIssueNeedsManagerPin("spillage"), false);
  });
});

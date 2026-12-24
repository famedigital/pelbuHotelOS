import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clampExtraBeds, initialExtraBedPlans, pickExtraBedNet, roomGetsExtraBed } from "./extra-bed-plans";

describe("clampExtraBeds", () => {
  it("caps beds at one per room and floors to whole beds", () => {
    assert.equal(clampExtraBeds(5, 3), 3);
    assert.equal(clampExtraBeds(2.9, 3), 2);
    assert.equal(clampExtraBeds(-1, 3), 0);
    assert.equal(clampExtraBeds(Number.NaN, 3), 0);
  });
});

describe("roomGetsExtraBed", () => {
  it("assigns beds to the first N rooms of the party", () => {
    assert.deepEqual([0, 1, 2].map((i) => roomGetsExtraBed(i, 2, 3)), [true, true, false]);
    assert.deepEqual([0, 1].map((i) => roomGetsExtraBed(i, 9, 2)), [true, true]);
    assert.equal(roomGetsExtraBed(0, 0, 3), false);
  });
});

describe("initialExtraBedPlans", () => {
  it("seeds every night with the bed, rate and meal plan", () => {
    const plans = initialExtraBedPlans(["2026-12-24", "2026-12-25"], 4500, "MAP", true);
    assert.deepEqual(plans, [
      { date: "2026-12-24", nightlyNet: 4500, mealPlan: "MAP", extraBed: true },
      { date: "2026-12-25", nightlyNet: 4500, mealPlan: "MAP", extraBed: true },
    ]);
  });

  it("leaves rooms without a bed on the default schedule", () => {
    assert.equal(initialExtraBedPlans(["2026-12-24"], 4500, "CP", false), undefined);
    assert.equal(initialExtraBedPlans([], 4500, "CP", true), undefined);
  });
});

describe("pickExtraBedNet", () => {
  it("uses the rate-card Extra band instead of the old Nu 1500 default", () => {
    assert.equal(
      pickExtraBedNet({
        cardExtraNet: 1800,
        propertyExtraBed: 1500,
        ratesLoaded: true,
        unloadedFallback: 1500,
      }),
      1800,
    );
  });

  it("falls back to the hotel extra-bed rate when the card Extra is blank", () => {
    assert.equal(
      pickExtraBedNet({
        cardExtraNet: 0,
        propertyExtraBed: 1800,
        ratesLoaded: true,
        unloadedFallback: 1500,
      }),
      1800,
    );
  });

  it("keeps the seed fallback only before rate cards load", () => {
    assert.equal(
      pickExtraBedNet({
        cardExtraNet: 1800,
        propertyExtraBed: 1800,
        ratesLoaded: false,
        unloadedFallback: 1500,
      }),
      1500,
    );
  });
});

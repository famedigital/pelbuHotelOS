import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  billingModeAllowsTaxInvoice,
  billingModeFromNotes,
  fullFocRatePatch,
  isStayBillingMode,
  roomFocRatePatch,
  stayBillingMode,
  BILLING_MODE_LABEL,
} from "./billing-mode.ts";

describe("room FOC · meals charged", () => {
  const plans = [
    { date: "2026-12-23", nightlyNet: 4500, mealPlan: "MAP", extraBed: true },
    { date: "2026-12-24", nightlyNet: 5200, mealPlan: "CP", extraBed: false },
  ];

  it("zeroes room nights but keeps each night's meal plan and extra bed", () => {
    const patch = roomFocRatePatch({ dailyPlans: plans, mealPlan: "MAP" });
    assert.equal(patch.nightlyNet, 0);
    assert.equal(patch.mealPlan, "MAP");
    assert.deepEqual(
      patch.dailyPlans?.map((d) => [d.nightlyNet, d.mealPlan, d.extraBed]),
      [
        [0, "MAP", true],
        [0, "CP", false],
      ],
    );
  });

  it("full FOC still drops meals and extra bed", () => {
    const patch = fullFocRatePatch({ dailyPlans: plans });
    assert.equal(patch.mealPlan, "EP");
    assert.ok(patch.dailyPlans?.every((d) => d.nightlyNet === 0 && d.mealPlan === "EP" && !d.extraBed));
  });

  it("works for stays without per-night plans", () => {
    assert.deepEqual(roomFocRatePatch({ mealPlan: "AP" }), { nightlyNet: 0, mealPlan: "AP" });
  });

  it("allows a tax invoice (meals are taxable); full FOC and no-bill do not", () => {
    assert.equal(billingModeAllowsTaxInvoice("room_foc"), true);
    assert.equal(billingModeAllowsTaxInvoice("standard"), true);
    assert.equal(billingModeAllowsTaxInvoice("complementary"), false);
    assert.equal(billingModeAllowsTaxInvoice("no_bill"), false);
  });

  it("is a recognised server billing mode", () => {
    assert.equal(isStayBillingMode("room_foc"), true);
    assert.equal(isStayBillingMode("bogus"), false);
    assert.equal(BILLING_MODE_LABEL.room_foc, "Room FOC · meals charged");
  });
});

describe("stayBillingMode", () => {
  it("defaults to standard", () => {
    assert.equal(stayBillingMode({}), "standard");
  });

  it("returns complementary when set", () => {
    assert.equal(stayBillingMode({ billingMode: "complementary" }), "complementary");
  });

  it("returns no_bill when set", () => {
    assert.equal(stayBillingMode({ billingMode: "no_bill" }), "no_bill");
  });

  it("labels complementary for desk chrome", () => {
    assert.equal(BILLING_MODE_LABEL.complementary, "Complementary");
  });
});

describe("billingModeFromNotes", () => {
  it("infers FOC from legacy notes marker", () => {
    assert.equal(
      billingModeFromNotes("FOC complementary — do not issue tax invoice"),
      "complementary",
    );
  });

  it("returns undefined for ordinary notes", () => {
    assert.equal(billingModeFromNotes("Late arrival"), undefined);
  });
});

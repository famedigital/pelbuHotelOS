import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  billingModeFromNotes,
  stayBillingMode,
  BILLING_MODE_LABEL,
} from "./billing-mode.ts";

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

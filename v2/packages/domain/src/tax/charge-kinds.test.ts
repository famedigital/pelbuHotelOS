import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chargeKindTaxPolicy, FOLIO_CHARGE_KINDS, isFolioChargeKind } from "./charge-kinds.js";
import { quoteNight } from "./index.js";

const property = { serviceChargeRate: 0.1, gstRate: 0.05, gstApplicable: true };

function quote(kind: string, net: number, gstOn = true) {
  const policy = chargeKindTaxPolicy(kind);
  return quoteNight(net, "net", {
    ...property,
    scApplicable: policy.scApplicable,
    gstApplicable: policy.gstApplicable && gstOn,
  });
}

describe("chargeKindTaxPolicy", () => {
  it("charges SC + GST on hotel services", () => {
    for (const kind of ["room", "fb", "laundry", "minibar", "transport", "fee_early_departure"]) {
      const q = quote(kind, 1000);
      assert.equal(q.serviceChargeBtn, 100, kind);
      assert.equal(q.gstBtn, 55, kind);
      assert.equal(q.totalBtn, 1155, kind);
    }
  });

  it("charges damage and lost key with GST but no SC", () => {
    for (const kind of ["damage", "lost_key"]) {
      const q = quote(kind, 1000);
      assert.equal(q.serviceChargeBtn, 0, kind);
      assert.equal(q.gstBtn, 50, kind);
      assert.equal(q.totalBtn, 1050, kind);
    }
  });

  it("follows the property when GST is off", () => {
    assert.equal(quote("damage", 1000, false).totalBtn, 1000);
    assert.equal(quote("transport", 1000, false).totalBtn, 1100);
  });

  it("passes paid-out money through with no SC and no GST", () => {
    const q = quote("paid_out", 850);
    assert.equal(q.serviceChargeBtn, 0);
    assert.equal(q.gstBtn, 0);
    assert.equal(q.totalBtn, 850);
  });

  it("keeps SC + GST for unknown legacy kinds", () => {
    assert.deepEqual(chargeKindTaxPolicy("charge"), { scApplicable: true, gstApplicable: true });
  });

  it("recognises every listed kind", () => {
    for (const k of FOLIO_CHARGE_KINDS) assert.ok(isFolioChargeKind(k));
    assert.equal(isFolioChargeKind("adjustment"), false);
  });
});

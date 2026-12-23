import assert from "node:assert/strict";
import { test } from "node:test";

const SC_RATE = 0.1;
const GST_RATE = 0.05;

function propertyTaxBreakdown(net, policy = { scOn: true, gstOn: false }) {
  const netAmount = Math.max(0, Math.round(net));
  const scAmount = policy.scOn ? Math.round(netAmount * SC_RATE) : 0;
  const bstAmount = policy.gstOn
    ? Math.round((netAmount + scAmount) * GST_RATE)
    : 0;
  return {
    netAmount,
    scAmount,
    bstAmount,
    totalAmount: netAmount + scAmount + bstAmount,
  };
}

test("desk default SC on GST off — laundry shirt 80 → 88", () => {
  const t = propertyTaxBreakdown(80);
  assert.equal(t.totalAmount, 88);
  assert.equal(t.bstAmount, 0);
});

test("GST 5% on base+SC — 1000 → 1155", () => {
  const t = propertyTaxBreakdown(1000, { scOn: true, gstOn: true });
  assert.equal(t.scAmount, 100);
  assert.equal(t.bstAmount, 55);
  assert.equal(t.totalAmount, 1155);
});

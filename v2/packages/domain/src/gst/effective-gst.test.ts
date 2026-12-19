import assert from "node:assert/strict";
import { test } from "node:test";
import {
  billOutputGstNu,
  effectiveInputGstCreditNu,
  effectiveLineGst,
  effectiveOutputGstNu,
  gstLineLabel,
  gstReceiptBanner,
  sumOutputGstNu,
} from "./effective-gst.js";

test("effectiveLineGst zeros SKU rate when shop unregistered", () => {
  assert.equal(effectiveLineGst(5, false), 0);
  assert.equal(effectiveLineGst(5, true), 5);
  assert.equal(effectiveLineGst(0, true), 0);
});

test("effectiveOutputGstNu never invents 5% for unregistered shop", () => {
  assert.equal(effectiveOutputGstNu(105, false), 0);
  assert.equal(effectiveOutputGstNu(105, true), 5);
});

test("billOutputGstNu prefers recorded gstNu only when registered", () => {
  assert.equal(billOutputGstNu({ totalNu: 7598, gstNu: 0 }, false), 0);
  assert.equal(billOutputGstNu({ totalNu: 7598 }, false), 0);
  assert.equal(billOutputGstNu({ totalNu: 299, gstNu: 14.24 }, true), 14.24);
  assert.equal(billOutputGstNu({ totalNu: 105 }, true), 5);
});

test("sumOutputGstNu matches recorded bills for unregistered shop", () => {
  const bills = [
    { totalNu: 450, gstNu: 0 },
    { totalNu: 299, gstNu: 0 },
    { totalNu: 100, gstNu: 0 },
  ];
  assert.equal(sumOutputGstNu(bills, false), 0);
  assert.equal(sumOutputGstNu(bills, true), 0);
});

test("effectiveInputGstCreditNu gated by registration (inclusive 5/105)", () => {
  assert.equal(effectiveInputGstCreditNu(10340, false), 0);
  assert.equal(effectiveInputGstCreditNu(105, true), 5);
  assert.equal(effectiveInputGstCreditNu(100, true), effectiveOutputGstNu(100, true));
});

test("labels for till / receipt", () => {
  assert.match(gstLineLabel(false), /Exempt|Nil|Unregistered/i);
  assert.equal(gstLineLabel(true), "5% GST");
  assert.match(gstReceiptBanner(false), /NIL|UNREGISTERED/i);
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TAX_POLICY_LINE_KIND,
  allocateOldestFirst,
  paymentMethodForChannel,
  planBulkSettlement,
  planFolioTaxPolicyAdjustment,
  summarizeAgencyBill,
  taxPolicyLineDescription,
} from "./index.js";

/** Room 10,000 net → SC 10% 1,000 → GST 5% on 11,000 = 550. */
const roomLine = { kind: "room", scAmount: 1000, gstAmount: 550 };

describe("planFolioTaxPolicyAdjustment", () => {
  it("no-op when policy matches posted tax", () => {
    const p = planFolioTaxPolicyAdjustment({
      lines: [roomLine],
      policy: { scExempt: false, gstExempt: false },
      gstRate: 0.05,
    });
    assert.equal(p.totalDelta, 0);
  });

  it("GST exempt removes all GST only", () => {
    const p = planFolioTaxPolicyAdjustment({
      lines: [roomLine],
      policy: { scExempt: false, gstExempt: true },
      gstRate: 0.05,
    });
    assert.equal(p.scDelta, 0);
    assert.equal(p.gstDelta, -550);
    assert.equal(p.totalDelta, -550);
  });

  it("SC exempt also removes GST charged on the SC leg", () => {
    const p = planFolioTaxPolicyAdjustment({
      lines: [roomLine],
      policy: { scExempt: true, gstExempt: false },
      gstRate: 0.05,
    });
    assert.equal(p.scDelta, -1000);
    assert.equal(p.gstDelta, -50);
    assert.deepEqual(p.target, { sc: 0, gst: 500 });
  });

  it("turning exemption off restores the originally posted tax", () => {
    const prior = { kind: TAX_POLICY_LINE_KIND, scAmount: -1000, gstAmount: -550 };
    const p = planFolioTaxPolicyAdjustment({
      lines: [roomLine, prior],
      policy: { scExempt: false, gstExempt: false },
      gstRate: 0.05,
    });
    assert.equal(p.scDelta, 1000);
    assert.equal(p.gstDelta, 550);
  });

  it("re-apply picks up charges posted after the exemption", () => {
    const prior = { kind: TAX_POLICY_LINE_KIND, scAmount: -1000, gstAmount: -550 };
    const late = { kind: "fb", scAmount: 100, gstAmount: 55 };
    const p = planFolioTaxPolicyAdjustment({
      lines: [roomLine, prior, late],
      policy: { scExempt: true, gstExempt: true },
      gstRate: 0.05,
    });
    assert.equal(p.scDelta, -100);
    assert.equal(p.gstDelta, -55);
  });

  it("reversed charges net out of the base", () => {
    const reversal = { kind: "reversal", scAmount: -1000, gstAmount: -550 };
    const p = planFolioTaxPolicyAdjustment({
      lines: [roomLine, reversal],
      policy: { scExempt: true, gstExempt: true },
      gstRate: 0.05,
    });
    assert.equal(p.totalDelta, 0);
  });

  it("description names both legs", () => {
    assert.equal(
      taxPolicyLineDescription({ scExempt: true, gstExempt: false }),
      "Tax policy · SC exempt · GST applied",
    );
  });
});

describe("summarizeAgencyBill", () => {
  it("TDS 2% on net + SC, excluding GST", () => {
    const s = summarizeAgencyBill({ net: 10000, sc: 1000, gst: 550, paid: 0, tdsApplies: true });
    assert.equal(s.gross, 11550);
    assert.equal(s.tds, 220);
    assert.equal(s.expectedRemittance, 11330);
    assert.equal(s.balance, 11550);
  });

  it("no TDS when not applicable", () => {
    const s = summarizeAgencyBill({ net: 10000, sc: 0, gst: 500, paid: 2000, tdsApplies: false });
    assert.equal(s.tds, 0);
    assert.equal(s.balance, 8500);
    assert.equal(s.expectedRemittance, 8500);
  });

  it("remittance never negative after overpayment", () => {
    const s = summarizeAgencyBill({ net: 1000, sc: 0, gst: 0, paid: 1000, tdsApplies: true });
    assert.equal(s.expectedRemittance, 0);
  });
});

describe("planBulkSettlement", () => {
  const folios = [
    { folioId: "a", amount: 6000, balance: 6000 },
    { folioId: "b", amount: 4000, balance: 5000 },
  ];

  it("splits TDS pro rata and ties totals", () => {
    const r = planBulkSettlement({ cashReceived: 9800, tdsAmount: 200, allocations: folios });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual(r.lines, [
      { folioId: "a", cash: 5880, tds: 120, total: 6000 },
      { folioId: "b", cash: 3920, tds: 80, total: 4000 },
    ]);
  });

  it("puts the rounding remainder on the last line", () => {
    const r = planBulkSettlement({
      cashReceived: 99.99,
      tdsAmount: 0.01,
      allocations: [
        { folioId: "a", amount: 33.33, balance: 50 },
        { folioId: "b", amount: 33.33, balance: 50 },
        { folioId: "c", amount: 33.34, balance: 50 },
      ],
    });
    assert.ok(r.ok);
    if (!r.ok) return;
    const tds = r.lines.reduce((s, l) => s + l.tds, 0);
    const cash = r.lines.reduce((s, l) => s + l.cash, 0);
    assert.equal(Math.round(tds * 100) / 100, 0.01);
    assert.equal(Math.round(cash * 100) / 100, 99.99);
  });

  it("refuses allocation mismatch", () => {
    const r = planBulkSettlement({ cashReceived: 9000, tdsAmount: 0, allocations: folios });
    assert.deepEqual(r, { ok: false, error: "SETTLEMENT_ALLOCATION_MISMATCH" });
  });

  it("refuses overpaying a folio", () => {
    const r = planBulkSettlement({
      cashReceived: 7000,
      tdsAmount: 0,
      allocations: [{ folioId: "a", amount: 7000, balance: 6000 }],
    });
    assert.deepEqual(r, { ok: false, error: "SETTLEMENT_EXCEEDS_FOLIO_BALANCE" });
  });

  it("refuses duplicate folios and empty input", () => {
    assert.deepEqual(
      planBulkSettlement({
        cashReceived: 2,
        tdsAmount: 0,
        allocations: [
          { folioId: "a", amount: 1, balance: 5 },
          { folioId: "a", amount: 1, balance: 5 },
        ],
      }),
      { ok: false, error: "SETTLEMENT_DUPLICATE_FOLIO" },
    );
    assert.deepEqual(planBulkSettlement({ cashReceived: 0, tdsAmount: 0, allocations: [] }), {
      ok: false,
      error: "SETTLEMENT_EMPTY",
    });
  });
});

describe("allocateOldestFirst / channels", () => {
  it("fills folios in order without over-allocating", () => {
    assert.deepEqual(
      allocateOldestFirst(7000, [
        { folioId: "a", balance: 5000 },
        { folioId: "z", balance: 0 },
        { folioId: "b", balance: 5000 },
      ]),
      [
        { folioId: "a", amount: 5000 },
        { folioId: "b", amount: 2000 },
      ],
    );
  });

  it("bank rails map to bank; owner stays out of the till", () => {
    assert.equal(paymentMethodForChannel("HDFC"), "bank");
    assert.equal(paymentMethodForChannel("BNB"), "bank");
    assert.equal(paymentMethodForChannel("Owner"), "owner");
    assert.equal(paymentMethodForChannel("mPay"), "mpay");
  });
});

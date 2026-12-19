import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeNetPayable,
  fyMonths,
  fyStartYearForYm,
  periodBounds,
  sumFolioOutput,
  sumProcurementInput,
} from "./filing.js";

describe("gst-filing", () => {
  it("FY starts July", () => {
    assert.equal(fyStartYearForYm("2026-08"), 2026);
    assert.equal(fyStartYearForYm("2026-06"), 2025);
    assert.equal(fyMonths(2026).length, 12);
    assert.equal(fyMonths(2026)[0]?.ym, "2026-07");
  });

  it("periodBounds for February", () => {
    const b = periodBounds("2026-02");
    assert.equal(b.fromDay, "2026-02-01");
    assert.equal(b.toDay, "2026-02-28");
  });

  it("net payable gates on registration and remits", () => {
    assert.deepEqual(
      computeNetPayable({
        gstRegistered: false,
        outputGstNu: 100,
        inputGstNu: 40,
      }),
      { netBeforeRemitNu: 0, netPayableNu: 0, remainingNu: 0 },
    );
    const n = computeNetPayable({
      gstRegistered: true,
      outputGstNu: 100,
      inputGstNu: 40,
      remittedNu: 30,
    });
    assert.equal(n.netPayableNu, 60);
    assert.equal(n.remainingNu, 30);
  });

  it("sums folio output and procurement input", () => {
    const out = sumFolioOutput({
      gstRegistered: true,
      lines: [
        { netAmount: 1000, scAmount: 100, gstAmount: 55, totalAmount: 1155 },
        { netAmount: 200, scAmount: 0, gstAmount: 0, totalAmount: 200 },
      ],
    });
    assert.equal(out.outputGstNu, 55);
    assert.equal(out.outputExemptNu, 200);
    assert.equal(out.outputSalesNu, 1100);

    const inn = sumProcurementInput({
      gstRegistered: true,
      bills: [
        { taxableBtn: 1000, gstBtn: 50, nonTaxableBtn: 100, grandTotalBtn: 1150 },
      ],
    });
    assert.equal(inn.inputGstNu, 50);
    assert.equal(inn.inputExemptNu, 100);
  });
});

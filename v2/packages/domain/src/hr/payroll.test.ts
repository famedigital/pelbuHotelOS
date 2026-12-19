import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculatePayrollLine } from "./payroll.js";

describe("calculatePayrollLine", () => {
  it("applies 11% NPPF on basic+allowances and subtracts other deductions", () => {
    const line = calculatePayrollLine({
      basicBtn: 10000,
      allowancesBtn: 2000,
      tipShareBtn: 500,
      otherDeductionsBtn: 300,
      daysWorked: 22,
    });
    assert.equal(line.nppfEmployeeBtn, 1320);
    assert.equal(line.grossBtn, 12500);
    assert.equal(line.netBtn, 10880);
    assert.equal(line.daysWorked, 22);
  });

  it("never returns negative day counts", () => {
    const line = calculatePayrollLine({
      basicBtn: 0,
      allowancesBtn: 0,
      daysWorked: -3,
    });
    assert.equal(line.daysWorked, 0);
    assert.equal(line.netBtn, 0);
  });
});

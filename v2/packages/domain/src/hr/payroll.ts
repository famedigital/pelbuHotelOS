import { buildSalarySlip } from "../ops-laws/sc-tip-pool.js";

export type PayrollLineInput = {
  basicBtn: number;
  allowancesBtn: number;
  tipShareBtn?: number;
  otherDeductionsBtn?: number;
  daysWorked: number;
};

export type PayrollLineResult = {
  daysWorked: number;
  grossBtn: number;
  nppfEmployeeBtn: number;
  otherDeductionsBtn: number;
  netBtn: number;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Bhutan payroll line: NPPF 11% of basic+allowances; tips optional; other deductions after slip. */
export function calculatePayrollLine(input: PayrollLineInput): PayrollLineResult {
  const basic = Math.max(0, input.basicBtn);
  const allowances = Math.max(0, input.allowancesBtn);
  const tips = Math.max(0, input.tipShareBtn ?? 0);
  const other = Math.max(0, input.otherDeductionsBtn ?? 0);
  const slip = buildSalarySlip({
    basicBtn: basic,
    allowancesBtn: allowances,
    tipShareBtn: tips,
  });
  const grossBtn = round2(basic + allowances + tips);
  return {
    daysWorked: Math.max(0, input.daysWorked),
    grossBtn,
    nppfEmployeeBtn: slip.nppfEmployeeBtn,
    otherDeductionsBtn: round2(other),
    netBtn: round2(slip.netPayBtn - other),
  };
}

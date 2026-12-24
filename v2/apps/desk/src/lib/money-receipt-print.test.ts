import assert from "node:assert/strict";
import test from "node:test";
import {
  moneyReceiptFileName,
  moneyReceiptVoucherNo,
  renderMoneyReceiptHtml,
  type MoneyReceiptInput,
} from "./money-receipt-print";

const base: MoneyReceiptInput = {
  hotel: {
    slug: "demo-hotel",
    name: "Pelbu Suites",
    dzongkhag: "Thimphu",
    address: "Norzin Lam",
    phone: "+975 2 000000",
    email: "desk@example.bt",
    tpn: "TPN123",
    tradeLicense: "LIC-9",
    logoUrl: "",
    bankName: "BoB",
    bankAccount: "201500000",
    mbobAccount: "",
    preparedBy: "Purni Maya Subba",
    invoiceFooter: "",
  },
  side: "receivable",
  voucherNo: "RCPT-AB12CD",
  date: "2026-12-24",
  partyName: "Journey <DMC>",
  partyPhone: "+975 17 000000",
  paid: 12500,
  tds: 250,
  mop: "mBoB",
  reference: "RRNO-88",
  notes: "December SOA",
  applied: [
    { refNo: "INV-2026-00011", amount: 8000 },
    { refNo: "INV-2026-00018", amount: 4750 },
  ],
  onAccount: 0,
  printedAt: new Date("2026-12-24T06:00:00Z"),
  autoPrint: false,
};

test("receipt prints letterhead, party, Nu words, and escaped names", () => {
  const html = renderMoneyReceiptHtml(base);
  assert.ok(html.includes("MONEY RECEIPT"));
  assert.ok(html.includes("Pelbu Suites"));
  assert.ok(html.includes("Thimphu:Bhutan"));
  assert.ok(html.includes("RCPT-AB12CD"));
  assert.ok(html.includes("24-Dec-2026"));
  assert.ok(html.includes("Journey &lt;DMC&gt;"));
  assert.ok(!html.includes("Journey <DMC>"));
  assert.ok(html.includes("INV-2026-00011"));
  assert.ok(html.includes("Ngultrum"));
  assert.ok(html.includes("TPN# TPN123"));
  assert.ok(html.includes("BoB A/c# 201500000"));
  assert.ok(html.includes("Authorized signature"));
  assert.ok(html.includes("Amount received"));
  assert.ok(html.includes("12,750.00"));
  assert.ok(html.includes("Purni Maya Subba"));
});

test("payable voucher uses payment wording and omits TDS", () => {
  const html = renderMoneyReceiptHtml({
    ...base,
    side: "payable",
    voucherNo: "VCH-99AA11",
    tds: 0,
    partyName: "Bhutan Foods",
  });
  assert.ok(html.includes("PAYMENT VOUCHER"));
  assert.ok(html.includes("Paid to:"));
  assert.ok(html.includes("Amount paid"));
  assert.ok(!html.includes("Amount received"));
  assert.ok(html.includes("VCH-99AA11"));
  assert.ok(!html.includes("TDS withheld"));
});

test("Punatshangchu receipt uses hotel paper letterhead and seals", () => {
  const html = renderMoneyReceiptHtml({
    ...base,
    hotel: {
      ...base.hotel,
      slug: "punatshangchu-cottage",
      name: "Punatshangchu Cottages",
      dzongkhag: "Wangdue",
    },
  });
  assert.ok(html.includes("Punatshangchu Cottages"));
  assert.ok(html.includes("Wangdue:Bhutan"));
  assert.ok(html.includes("TPN# PAB01476"));
  assert.ok(html.includes("GST TPN# P10156232-03"));
  assert.ok(html.includes("License# 1022083"));
  assert.ok(html.includes("BoB A/c# 201537571"));
  assert.ok(html.includes("/brand/punatshangchu/logo.png"));
  assert.ok(html.includes("/brand/punatshangchu/company-seal.png"));
  assert.ok(html.includes("MONEY RECEIPT"));
});

test("voucher numbers follow ledger prefixes", () => {
  assert.equal(moneyReceiptVoucherNo("receivable", "ab12cd34-0000-4000-8000-000000000001"), "RCPT-AB12CD");
  assert.equal(moneyReceiptVoucherNo("payable", "99aa11xx-0000-4000-8000-000000000001"), "VCH-99AA11");
});

test("download file name stays stable for later reprint", () => {
  assert.equal(moneyReceiptFileName("RCPT-AB12CD"), "RCPT-AB12CD.html");
  assert.equal(moneyReceiptFileName("VCH 99/AA"), "VCH_99_AA.html");
});

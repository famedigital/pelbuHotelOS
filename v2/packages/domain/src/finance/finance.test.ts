import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allocateLandedCosts,
  basePiecesFromLine,
  allocateIncomeMoney,
  buildFolioIncomeRows,
  buildHotelBooks,
  buildTaxInvoiceIncomeRows,
  buildWalkInPosIncomeRows,
  classifyIncomeDept,
  resolveIncomeDept,
  splitIncomeByPosItems,
  walkInPosWeight,
  itemizationStatus,
  lotHealth,
  monthBounds,
  normalizeHeadName,
  planFefoDrain,
  purchaseGst,
  rtgsFeeGst,
  setQtyDelta,
  splitGstInclusive,
  summarizeIncome,
  undoPreflight,
  validatePurchaseLines,
  validateVoucherLines,
  type BooksInput,
  type FolioIncomeSource,
  type TaxInvoiceIncomeSource,
} from "./index.js";

const folio = (p: Partial<FolioIncomeSource>): FolioIncomeSource => ({
  lineId: "l1",
  postedAt: "2026-12-01T10:00:00Z",
  kind: "room",
  description: "Room night",
  net: 1000,
  sc: 100,
  gst: 55,
  total: 1155,
  confirmationNo: "C-1",
  guestName: "Pema",
  roomNumber: "101",
  payer: "guest",
  invoiced: false,
  ...p,
});

const doc = (p: Partial<TaxInvoiceIncomeSource>): TaxInvoiceIncomeSource => ({
  docId: "d1",
  docNo: "INV-2026-0001",
  kind: "INV",
  status: "issued",
  issuedAt: "2026-12-02T10:00:00Z",
  amount: 1050,
  settlementStatus: null,
  paidAmount: 0,
  party: "Agent A",
  guestName: null,
  stayRef: "C-1",
  supersededBy: null,
  ...p,
});

describe("finance money", () => {
  it("splits GST-inclusive totals", () => {
    assert.deepEqual(splitGstInclusive(1050), { taxable: 1000, gst: 50, total: 1050 });
  });
  it("gives month bounds incl. leap February", () => {
    assert.deepEqual(monthBounds("2028-02-10"), { from: "2028-02-01", to: "2028-02-29" });
    assert.deepEqual(monthBounds("2026-12-23"), { from: "2026-12-01", to: "2026-12-31" });
  });
});

describe("income folio | tax invoice", () => {
  it("folio mode keeps revenue lines and flags not-yet-invoiced", () => {
    const rows = buildFolioIncomeRows([
      folio({ lineId: "a" }),
      folio({ lineId: "b", kind: "payment", total: -1155 }),
      folio({ lineId: "c", kind: "deposit" }),
      folio({ lineId: "d", kind: "fb", invoiced: true, net: 200, sc: 0, gst: 10, total: 210 }),
    ]);
    assert.deepEqual(rows.map((r) => r.id), ["a", "d"]);
    assert.equal(rows[0]!.status, "not_invoiced");
    assert.equal(rows[1]!.status, "posted");
    assert.equal(rows[1]!.head, "fnb");
    const s = summarizeIncome("folio", rows);
    assert.equal(s.total, 1365);
    assert.equal(s.byHead[0]!.head, "rooms");
  });

  it("tax invoice mode counts issued INV/PSBN only", () => {
    const rows = buildTaxInvoiceIncomeRows([
      doc({ docId: "ok" }),
      doc({ docId: "void", status: "void" }),
      doc({ docId: "sup", supersededBy: "x" }),
      doc({ docId: "rcp", kind: "RCP" }),
      doc({ docId: "pos", kind: "PSBN", docNo: "PSBN-1", amount: 210, settlementStatus: "paid" }),
      doc({ docId: "part", docNo: "INV-2026-0002", paidAmount: 500 }),
    ]);
    assert.deepEqual(rows.map((r) => r.id).sort(), ["ok", "part", "pos"]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.equal(byId.ok!.gst, 50);
    assert.equal(byId.ok!.status, "unpaid");
    assert.equal(byId.pos!.status, "paid");
    assert.equal(byId.pos!.head, "fnb");
    assert.equal(byId.part!.status, "partial");
    assert.equal(byId.part!.open, 550);
  });
});

describe("income department filters", () => {
  it("recovers a department when the API row has no dept", () => {
    assert.equal(resolveIncomeDept({ head: "rooms", description: "INV · PC-2026-10013" }), "rooms");
    assert.equal(resolveIncomeDept({ head: "fnb", description: "PSBN · Table 4" }), "food");
    assert.equal(resolveIncomeDept({ head: "fnb", description: "Cafe latte" }), "cafe");
    assert.equal(resolveIncomeDept({ dept: "bar", head: "fnb", description: "Dinner" }), "bar");
    assert.equal(resolveIncomeDept({ head: "laundry", description: "Laundry · bag 4" }), "laundry");
  });

  it("classifies meal plan, banquet, spa, and minibar", () => {
    assert.equal(classifyIncomeDept({ kind: "fb", description: "MAP meal plan · 2026-12-23" }), "food");
    assert.equal(classifyIncomeDept({ kind: "fb", category: "banquet", name: "Conference Tea Set" }), "conference");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "Hot stone massage" }), "spa");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "Latte" }), "cafe");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "Butter croissant", category: "pastry" }), "cafe");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "Red wine" }), "bar");
    assert.equal(classifyIncomeDept({ kind: "fb", category: "bar", station: "bar", name: "Ara" }), "bar");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "Latte", outletLabel: "Restaurant" }), "cafe");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "Club sandwich", category: "restaurant", outletLabel: "Cafe" }), "food");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "House special", outletLabel: "Cafe" }), "cafe");
    assert.equal(classifyIncomeDept({ kind: "fb", name: "House pour", outletLabel: "Bar" }), "bar");
    assert.equal(classifyIncomeDept({ kind: "extra", description: "Spa · hot stone" }), "spa");
    assert.equal(classifyIncomeDept({ kind: "minibar", description: "Minibar · Coke" }), "other");
    assert.equal(classifyIncomeDept({ kind: "room", description: "Standard Double" }), "rooms");
    assert.equal(classifyIncomeDept({ kind: "laundry", description: "Laundry · bag 4" }), "laundry");
  });

  it("keeps a reversal on the original department", () => {
    assert.equal(
      classifyIncomeDept({
        kind: "adjustment",
        description: "Reversal · Room · Standard Double · Duplicate StayHub repair",
      }),
      "rooms",
    );
    assert.equal(
      classifyIncomeDept({
        kind: "adjustment",
        description: "Reversal · MAP meal plan · 2026-12-23 · night audit",
      }),
      "food",
    );
  });

  it("splits a mixed POS ticket back to the folio line total", () => {
    const money = { net: 1000, sc: 100, gst: 55, total: 1155 };
    const slices = splitIncomeByPosItems(money, [
      { name: "Ema datshi", category: "restaurant", station: "kitchen", lineNet: 700 },
      { name: "Ara", category: "bar", station: "bar", lineNet: 300 },
    ], "F&B Table 4");
    assert.deepEqual(
      slices.map((s) => s.dept).sort(),
      ["bar", "food"],
    );
    const sum = slices.reduce((s, r) => s + r.money.total, 0);
    assert.equal(Math.round(sum * 100) / 100, 1155);
    const rows = buildFolioIncomeRows([
      folio({
        lineId: "fb1",
        kind: "fb",
        description: "F&B Table 4",
        net: 1000,
        sc: 100,
        gst: 55,
        total: 1155,
        posItems: [
          { name: "Ema datshi", category: "restaurant", station: "kitchen", lineNet: 700 },
          { name: "Latte", category: "cafe", station: "pass", lineNet: 300 },
        ],
      }),
    ]);
    assert.equal(rows.length, 2);
    assert.equal(roundSum(rows), 1155);
    assert.ok(rows.some((r) => r.dept === "cafe"));
    assert.ok(rows.some((r) => r.dept === "food"));
  });

  it("walk-in weight excludes the room-charged share", () => {
    assert.equal(walkInPosWeight(1000, 400), 0.6);
    assert.equal(walkInPosWeight(1000, 1000), 0);
    const rows = buildWalkInPosIncomeRows([
      {
        orderId: "aaaaaaaa-0000-4000-8000-000000000001",
        postedAt: "2026-12-04",
        invoiceNo: "INV-POS-2026-0001",
        tableLabel: "Spa desk",
        net: 1000,
        sc: 0,
        gst: 50,
        total: 1050,
        roomPaid: 1050,
        invoiced: true,
        items: [{ name: "Hot stone massage", category: "spa", lineNet: 1000 }],
      },
      {
        orderId: "aaaaaaaa-0000-4000-8000-000000000002",
        postedAt: "2026-12-04",
        invoiceNo: "INV-POS-2026-0002",
        tableLabel: "Bar 1",
        net: 400,
        sc: 0,
        gst: 20,
        total: 420,
        roomPaid: 0,
        invoiced: true,
        items: [{ name: "Red wine", category: "bar", station: "bar", lineNet: 400 }],
      },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.dept, "bar");
    assert.equal(rows[0]!.total, 420);
    assert.equal(rows[0]!.party, "POS Bar 1");
  });

  it("splits a POS invoice into food, bar, cafe, and spa", () => {
    const rows = buildTaxInvoiceIncomeRows([
      doc({
        docId: "pos-mix",
        docNo: "INV-POS-2026-0009",
        kind: "PSBN",
        amount: 1050,
        settlementStatus: "paid",
        posItems: [
          { name: "Ema datshi", category: "restaurant", station: "kitchen", lineNet: 400 },
          { name: "Red wine", category: "bar", station: "bar", lineNet: 300 },
          { name: "Latte", category: "cafe", station: "pass", lineNet: 200 },
          { name: "Hot stone massage", category: "spa", lineNet: 100 },
        ],
      }),
    ]);
    assert.deepEqual(
      rows.map((r) => r.dept).sort(),
      ["bar", "cafe", "food", "spa"],
    );
    assert.equal(roundSum(rows), 1050);
  });

  it("splits a mixed POS invoice from item names when category is missing", () => {
    const rows = buildTaxInvoiceIncomeRows([
      doc({
        docId: "pos-names",
        docNo: "INV-POS-2026-0010",
        kind: "PSBN",
        amount: 840,
        settlementStatus: "paid",
        posItems: [
          { name: "Ema datshi", outletLabel: "Restaurant", lineNet: 400 },
          { name: "Latte", outletLabel: "Restaurant", lineNet: 200 },
          { name: "Red wine", outletLabel: "Restaurant", lineNet: 150 },
          { name: "Hot stone massage", outletLabel: "Spa", lineNet: 50 },
        ],
      }),
    ]);
    assert.deepEqual(
      rows.map((r) => r.dept).sort(),
      ["bar", "cafe", "food", "spa"],
    );
    assert.equal(roundSum(rows), 840);
  });

  it("splits a stay invoice by folio department shares", () => {
    const rows = buildTaxInvoiceIncomeRows([
      doc({
        docId: "mix",
        amount: 2100,
        paidAmount: 2100,
        settlementStatus: "paid",
        folioLines: [
          folio({ lineId: "r", kind: "room", total: 1155, net: 1000, sc: 100, gst: 55 }),
          folio({
            lineId: "f",
            kind: "fb",
            description: "F&B Table 4",
            total: 945,
            net: 900,
            sc: 0,
            gst: 45,
            posItems: [
              { name: "Ema datshi", category: "restaurant", lineNet: 500 },
              { name: "Latte", category: "cafe", lineNet: 200 },
              { name: "Red wine", category: "bar", station: "bar", lineNet: 150 },
              { name: "Hot stone massage", lineNet: 50 },
            ],
          }),
        ],
      }),
    ]);
    assert.deepEqual(
      rows.map((r) => r.dept).sort(),
      ["bar", "cafe", "food", "rooms", "spa"],
    );
    assert.equal(roundSum(rows), 2100);
    assert.equal(roundNuPaid(rows), 2100);
  });

  it("allocateIncomeMoney remainder lands on the last share", () => {
    const parts = allocateIncomeMoney({ net: 10, sc: 0, gst: 0, total: 10 }, [1, 1, 1]);
    assert.equal(parts.reduce((s, p) => s + p.total, 0), 10);
  });
});

function roundSum(rows: { total: number }[]): number {
  return Math.round(rows.reduce((s, r) => s + r.total, 0) * 100) / 100;
}

function roundNuPaid(rows: { paid: number }[]): number {
  return Math.round(rows.reduce((s, r) => s + r.paid, 0) * 100) / 100;
}

describe("hotel books", () => {
  const base: BooksInput = {
    from: "2026-12-01",
    to: "2026-12-31",
    folioRevenue: [{ head: "rooms", label: "Room revenue", net: 10000, sc: 1000, gst: 550 }],
    posWalkIn: { net: 2000, sc: 0, gst: 100 },
    spend: [
      { head: "Drinks", department: "Bar", accountGroup: "stock", amount: 1050, inputGst: 50 },
      { head: "Gas", department: "Kitchen", accountGroup: "direct_expense", amount: 500, inputGst: 0 },
    ],
    wages: 3000,
    utilities: 400,
    vouchers: [],
    bankLines: [{ category: "Bank charges", debit: 20, credit: 0 }],
    cash: 5000,
    bank: 8000,
    receivables: 2000,
    payables: 1050,
    openingStock: 500,
    closingStock: 700,
    gstRemitted: 0,
  };

  it("builds P&L with COGS = opening + purchases − closing", () => {
    const b = buildHotelBooks(base);
    assert.equal(b.salesNet, 12000);
    assert.equal(b.cogs, 800);
    assert.equal(b.gross, 11200);
    assert.equal(b.otherIncome, 1000);
    assert.equal(b.opex, 3920);
    assert.equal(b.net, 8280);
    assert.equal(b.gstPayable, 600);
  });

  it("trial balance always balances via retained earnings", () => {
    const b = buildHotelBooks(base);
    assert.equal(b.trialBalanced, true);
    assert.equal(b.trialDebit, b.trialCredit);
  });

  it("excludes GST remittance payments from opex", () => {
    const b = buildHotelBooks({
      ...base,
      vouchers: [{ kind: "payment", amount: 600, particulars: "GST remittance Dec" }],
      gstRemitted: 600,
    });
    assert.equal(b.opex, 3920);
    assert.equal(b.gstPayable, 0);
  });
});

describe("vouchers", () => {
  it("requires balanced one-sided lines", () => {
    assert.deepEqual(
      validateVoucherLines([
        { ledger: "Cash", debit: 100, credit: 0 },
        { ledger: "Capital", debit: 0, credit: 100 },
      ]),
      { ok: true, amount: 100 },
    );
    assert.equal(validateVoucherLines([{ ledger: "Cash", debit: 100, credit: 0 }]).ok, false);
    assert.equal(
      validateVoucherLines([
        { ledger: "Cash", debit: 100, credit: 0 },
        { ledger: "Capital", debit: 0, credit: 90 },
      ]).ok,
      false,
    );
    assert.equal(
      validateVoucherLines([
        { ledger: "Cash", debit: 100, credit: 100 },
        { ledger: "Capital", debit: 0, credit: 0 },
      ]).ok,
      false,
    );
  });
});

describe("account heads", () => {
  it("normalizes head names", () => {
    assert.equal(normalizeHeadName("  Soft   Drinks "), "soft drinks");
  });
});

describe("purchase maths", () => {
  it("converts case and bottle to base pieces / ml", () => {
    assert.equal(basePiecesFromLine({ qty: 2, unit: "case", pcsPerUnit: 24 }), 48);
    assert.equal(basePiecesFromLine({ qty: 3, unit: "bottle", pcsPerUnit: 750 }), 2250);
    assert.equal(basePiecesFromLine({ qty: 5, unit: "kg", pcsPerUnit: 0 }), 5);
  });
  it("handles GST modes", () => {
    assert.deepEqual(purchaseGst(1050, "inclusive"), { taxable: 1000, gst: 50, total: 1050 });
    assert.deepEqual(purchaseGst(1000, "exclusive"), { taxable: 1000, gst: 50, total: 1050 });
    assert.deepEqual(purchaseGst(1000, "none"), { taxable: 1000, gst: 0, total: 1000 });
    assert.equal(rtgsFeeGst({ rtgsFee: 30 }), 1.5);
  });
  it("spreads landed charges by value and sums exactly", () => {
    const out = allocateLandedCosts(
      [
        { qty: 1, unit: "case", pcsPerUnit: 12, unitCost: 1200 },
        { qty: 10, unit: "pcs", pcsPerUnit: 1, unitCost: 30 },
      ],
      { transport: 100, loading: 0.01 },
    );
    assert.equal(Math.round((out[0]!.extra + out[1]!.extra) * 100) / 100, 100.01);
    assert.equal(out[0]!.landedPerPiece, Math.round(((1200 + out[0]!.extra) / 12) * 10000) / 10000);
  });
  it("tracks quick bill itemization", () => {
    assert.deepEqual(itemizationStatus(1000, [400, 600]), { allocated: 1000, unallocated: 0, complete: true, over: false });
    assert.equal(itemizationStatus(1000, [400]).complete, false);
    assert.equal(itemizationStatus(1000, [700, 400]).over, true);
  });
  it("validates lines", () => {
    assert.equal(validatePurchaseLines([]).ok, false);
    assert.equal(validatePurchaseLines([{ name: "Coke", qty: 1, unit: "case", pcsPerUnit: 0, unitCost: 10 }]).ok, false);
    assert.equal(validatePurchaseLines([{ name: "Coke", qty: 1, unit: "case", pcsPerUnit: 24, unitCost: 10 }]).ok, true);
  });
});

describe("stock lots", () => {
  const lots = [
    { id: "late", qty: 5, expiryDate: "2027-06-01", stockedAt: "2026-01-01" },
    { id: "none", qty: 5, expiryDate: null, stockedAt: "2025-01-01" },
    { id: "soon", qty: 3, expiryDate: "2027-01-01", stockedAt: "2026-06-01" },
  ];
  it("drains earliest expiry first, no-expiry last", () => {
    const plan = planFefoDrain(lots, 9);
    assert.ok(plan.ok);
    if (plan.ok) {
      assert.deepEqual(plan.takes, [
        { lotId: "soon", qty: 3 },
        { lotId: "late", qty: 5 },
        { lotId: "none", qty: 1 },
      ]);
    }
  });
  it("fails closed when short", () => {
    const plan = planFefoDrain(lots, 20);
    assert.equal(plan.ok, false);
  });
  it("set-qty delta and health", () => {
    assert.equal(setQtyDelta(12, 9.5), -2.5);
    assert.equal(lotHealth(-1), "expired");
    assert.equal(lotHealth(10), "hazard");
    assert.equal(lotHealth(20), "expiring");
    assert.equal(lotHealth(null), "no_expiry");
  });
  it("undo preflight blocks when shelf is short", () => {
    assert.deepEqual(undoPreflight([{ lineId: "1", name: "Coke", receivedQty: 24, lotQty: 24 }]), { ok: true });
    const r = undoPreflight([{ lineId: "1", name: "Coke", receivedQty: 24, lotQty: 20 }]);
    assert.equal(r.ok, false);
  });
});

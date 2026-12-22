import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agePartyBills,
  addPartyAging,
  billPayStatus,
  buildPartyLedger,
  summarizeBillStatus,
  type PartyLedgerEntry,
} from "./party-aging.js";

test("ages open bills into 0-30 / 31-60 / 61-90 / 90+ and keeps future bills not due", () => {
  const a = agePartyBills(
    [
      { billDate: "2026-12-20", pending: 1000 },
      { billDate: "2026-11-15", pending: 500 },
      { billDate: "2026-10-10", pending: 250 },
      { billDate: "2026-08-01", pending: 100 },
      { billDate: "2026-12-30", pending: 4000 },
      { billDate: "2026-12-01", pending: 0 },
      { billDate: "2026-12-01", pending: -50 },
    ],
    "2026-12-22",
  );
  assert.equal(a.b0_30, 1000);
  assert.equal(a.b31_60, 500);
  assert.equal(a.b61_90, 250);
  assert.equal(a.b90_plus, 100);
  assert.equal(a.notDue, 4000);
  assert.equal(a.pending, 5850);
  assert.equal(a.openBillCount, 5);
  assert.equal(a.oldestAgeDays, 143);
});

test("bucket edges: 30 → 0-30, 31 → 31-60, 90 → 61-90, 91 → 90+", () => {
  const a = agePartyBills(
    [
      { billDate: "2026-11-22", pending: 1 },
      { billDate: "2026-11-21", pending: 2 },
      { billDate: "2026-09-23", pending: 4 },
      { billDate: "2026-09-22", pending: 8 },
    ],
    "2026-12-22",
  );
  assert.deepEqual([a.b0_30, a.b31_60, a.b61_90, a.b90_plus], [1, 2, 4, 8]);
});

test("addPartyAging sums buckets and keeps oldest age", () => {
  const x = agePartyBills([{ billDate: "2026-12-01", pending: 10 }], "2026-12-22");
  const y = agePartyBills([{ billDate: "2026-09-01", pending: 5 }], "2026-12-22");
  const t = addPartyAging(x, y);
  assert.equal(t.pending, 15);
  assert.equal(t.oldestAgeDays, 112);
  assert.equal(t.openBillCount, 2);
});

test("bill status and money chips", () => {
  assert.equal(billPayStatus(1000, 1000), "unpaid");
  assert.equal(billPayStatus(1000, 400), "partial");
  assert.equal(billPayStatus(1000, 0), "paid");
  assert.equal(billPayStatus(1000, -20), "paid");
  const s = summarizeBillStatus([
    { amount: 1000, pending: 1000 },
    { amount: 1000, pending: 400 },
    { amount: 500, pending: 0 },
  ]);
  assert.equal(s.unpaid, 1400);
  assert.equal(s.partialPaid, 600);
  assert.equal(s.paid, 500);
  assert.equal(s.all, 2500);
  assert.deepEqual(s.counts, { total: 3, unpaid: 1, partial: 1, paid: 1 });
});

const entries: PartyLedgerEntry[] = [
  { id: "b1", date: "2026-11-01", effect: "increase", amount: 10000, voucherType: "Sales", vchNo: "C-1", label: "Stay" },
  { id: "p1", date: "2026-11-20", effect: "decrease", amount: 4000, voucherType: "Receipt", vchNo: "R-1", label: "mBoB" },
  { id: "b2", date: "2026-12-05", effect: "increase", amount: 6000, voucherType: "Sales", vchNo: "C-2", label: "Stay" },
  { id: "p2", date: "2026-12-05", effect: "decrease", amount: 1000, voucherType: "Receipt", vchNo: "R-2", label: "Cash" },
];

test("receivable ledger: bills debit, receipts credit, running balance, same-day bill before receipt", () => {
  const l = buildPartyLedger({ side: "receivable", entries });
  assert.equal(l.opening, 0);
  assert.deepEqual(
    l.rows.map((r) => [r.id, r.debit, r.credit, r.balance]),
    [
      ["b1", 10000, 0, 10000],
      ["p1", 0, 4000, 6000],
      ["b2", 6000, 0, 12000],
      ["p2", 0, 1000, 11000],
    ],
  );
  assert.equal(l.closing, 11000);
});

test("from/to window folds earlier entries into opening and drops later ones", () => {
  const l = buildPartyLedger({ side: "receivable", entries, from: "2026-12-01", to: "2026-12-31" });
  assert.equal(l.opening, 6000);
  assert.equal(l.rows.length, 2);
  assert.equal(l.rows[0]!.balance, 12000);
  assert.equal(l.closing, 11000);
  const before = buildPartyLedger({ side: "receivable", entries, to: "2026-11-30" });
  assert.equal(before.closing, 6000);
  const emptyWindow = buildPartyLedger({ side: "receivable", entries, from: "2027-01-01" });
  assert.equal(emptyWindow.rows.length, 0);
  assert.equal(emptyWindow.closing, 11000);
});

test("payable ledger: bills credit, payments debit, balance = owed", () => {
  const l = buildPartyLedger({ side: "payable", entries });
  assert.equal(l.rows[0]!.credit, 10000);
  assert.equal(l.rows[1]!.debit, 4000);
  assert.equal(l.closing, 11000);
});

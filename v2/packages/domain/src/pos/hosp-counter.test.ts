import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hospBillableNet,
  hospCanCancelLine,
  hospCanClearCheck,
  hospCanVoidLine,
  hospCheckTotals,
  hospFireableQty,
  hospTenderIssuesInvoice,
  resolveHospTender,
} from "./hosp-counter.js";

describe("hosp counter check math", () => {
  const lines = [
    { qty: 2, netUnit: 350, firedQty: 0, lineStatus: "approved" as const },
    { qty: 1, netUnit: 500, firedQty: 1, lineStatus: "approved" as const },
    { qty: 3, netUnit: 100, firedQty: 0, lineStatus: "pending" as const },
    { qty: 1, netUnit: 900, firedQty: 1, lineStatus: "voided" as const },
  ];

  it("bills approved lines only", () => {
    assert.equal(hospBillableNet(lines), 1200);
    const t = hospCheckTotals(lines);
    assert.equal(t.net, 1200);
    assert.equal(t.sc, 120);
    assert.equal(t.total, 1320);
  });

  it("fires only unsent approved qty", () => {
    assert.equal(hospFireableQty(lines[0]!), 2);
    assert.equal(hospFireableQty(lines[1]!), 0);
    assert.equal(hospFireableQty(lines[2]!), 0);
  });

  it("cancel before fire, void after fire", () => {
    assert.equal(hospCanCancelLine(lines[0]!), true);
    assert.equal(hospCanCancelLine(lines[1]!), false);
    assert.equal(hospCanVoidLine(lines[1]!), true);
    assert.equal(hospCanVoidLine(lines[0]!), false);
  });

  it("clear only when nothing fired", () => {
    assert.equal(hospCanClearCheck(lines), false);
    assert.equal(hospCanClearCheck([lines[0]!, lines[2]!]), true);
  });
});

describe("hosp counter tender", () => {
  it("cash short fails closed", () => {
    const r = resolveHospTender({ totalBtn: 1732.5, mop: "cash", cashGivenBtn: 550 });
    assert.equal(r.ok, false);
  });

  it("cash returns change", () => {
    const r = resolveHospTender({ totalBtn: 1320, mop: "cash", cashGivenBtn: 1500 });
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.changeBtn, 180);
      assert.equal(r.legs[0]!.amount, 1320);
    }
  });

  it("qr needs journal", () => {
    assert.equal(resolveHospTender({ totalBtn: 100, mop: "qr" }).ok, false);
    const r = resolveHospTender({ totalBtn: 100, mop: "qr", journal: "JR123" });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.legs[0]!.tender, "rma_qr");
  });

  it("split must equal bill total", () => {
    const bad = resolveHospTender({
      totalBtn: 1000,
      mop: "split",
      splits: [
        { mop: "cash", amountNu: 400 },
        { mop: "card", amountNu: 500 },
      ],
    });
    assert.equal(bad.ok, false);
    const good = resolveHospTender({
      totalBtn: 1000,
      mop: "split",
      splits: [
        { mop: "cash", amountNu: 400 },
        { mop: "qr", amountNu: 600, journal: "J9" },
      ],
    });
    assert.equal(good.ok, true);
    if (good.ok) assert.equal(good.legs.length, 2);
  });

  it("room charge is one folio leg without invoice", () => {
    const r = resolveHospTender({ totalBtn: 880, mop: "room" });
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.legs[0]!.tender, "room_charge");
      assert.equal(hospTenderIssuesInvoice(r.legs), false);
    }
  });

  it("credit leg defers invoice", () => {
    const r = resolveHospTender({ totalBtn: 500, mop: "credit" });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(hospTenderIssuesInvoice(r.legs), false);
    const c = resolveHospTender({ totalBtn: 500, mop: "card" });
    if (c.ok) assert.equal(hospTenderIssuesInvoice(c.legs), true);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyBarSale,
  bottlesFromCases,
  formatMenuStockLabel,
  formatPeksPerBottleLabel,
  mlFromBottles,
  peksPerBottle,
  receiveQtyInBaseUnit,
  sellQtyInBaseUnit,
  servingsLeft,
} from "./index.js";

describe("bar pour packs", () => {
  it("Old Monk 300ml → 10 peks at 30ml", () => {
    assert.equal(peksPerBottle(300, 30), 10);
    assert.equal(formatPeksPerBottleLabel(300, 30), "1 bottle (300 ml) = 10 peks");
  });

  it("receive 2 bottles → +600ml", () => {
    const r = receiveQtyInBaseUnit({
      unit: "bottle",
      amount: 2,
      bottleSizeMl: 300,
    });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.baseQty, 600);
  });

  it("receive 1 carton of 24 beer → 24 ea", () => {
    const r = receiveQtyInBaseUnit({
      unit: "carton",
      amount: 1,
      bottlesPerCase: 24,
    });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.baseQty, 24);
  });

  it("receive carton spirits → ml", () => {
    const r = receiveQtyInBaseUnit({
      unit: "carton",
      amount: 1,
      bottlesPerCase: 12,
      bottleSizeMl: 750,
    });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.baseQty, 9000);
  });

  it("sell 3 peks drains 90ml", () => {
    const r = sellQtyInBaseUnit({ sellSize: "pek", qty: 3, pourMl: 30 });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.baseQty, 90);
  });

  it("sell bottle drains full bottle ml", () => {
    const r = sellQtyInBaseUnit({
      sellSize: "bottle",
      qty: 1,
      bottleSizeMl: 300,
    });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.baseQty, 300);
  });

  it("applyBarSale tracks remaining after pek then bottle", () => {
    let onHand = 600;
    const a = applyBarSale({
      onHand,
      sellSize: "pek",
      qty: 3,
      pourMl: 30,
      bottleSizeMl: 300,
    });
    assert.equal(a.ok, true);
    if (a.ok) {
      assert.equal(a.drained, 90);
      onHand = a.nextOnHand;
      assert.equal(onHand, 510);
    }
    const b = applyBarSale({
      onHand,
      sellSize: "bottle",
      qty: 1,
      pourMl: 30,
      bottleSizeMl: 300,
    });
    assert.equal(b.ok, true);
    if (b.ok) {
      assert.equal(b.nextOnHand, 210);
    }
  });

  it("fails closed on insufficient stock", () => {
    const r = applyBarSale({
      onHand: 20,
      sellSize: "pek",
      qty: 1,
      pourMl: 30,
    });
    assert.equal(r.ok, false);
  });

  it("helpers", () => {
    assert.equal(mlFromBottles(2, 750), 1500);
    assert.equal(bottlesFromCases(2, 24), 48);
    assert.equal(servingsLeft(510, 30), 17);
    const label = formatMenuStockLabel({
      qtyOnHand: 510,
      sellSize: "pek",
      pourMl: 30,
      bottleSizeMl: 300,
    });
    assert.match(label, /17 peks/);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  catalogLedgerTotals,
  skuLedgerRollup,
  type StockMovement,
  type StockSku,
} from "./inventory-store";

const base: StockSku = {
  id: "sku-a",
  code: "A",
  name: "Alpha",
  uom: "ea",
  onHand: 8,
  openingQty: 10,
  reorderAt: 2,
  category: "bar",
};

describe("skuLedgerRollup", () => {
  it("reports opening, reduced, and on hand", () => {
    const moves: StockMovement[] = [
      {
        id: "1",
        skuId: "sku-a",
        delta: -2,
        reason: "pos_sale",
        note: "sale",
        at: new Date().toISOString(),
      },
    ];
    const r = skuLedgerRollup(base, moves);
    assert.equal(r.opening, 10);
    assert.equal(r.reduced, 2);
    assert.equal(r.onHand, 8);
  });

  it("sums catalog totals", () => {
    const t = catalogLedgerTotals([base], []);
    assert.equal(t.opening, 10);
    assert.equal(t.onHand, 8);
    assert.equal(t.reduced, 0);
  });
});

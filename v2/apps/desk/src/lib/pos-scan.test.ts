import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterPosScanItems, resolvePosScanHit } from "./pos-scan";

const menu = [
  { id: "1", name: "Red Label pek", barcode: "890123", inventorySkuCode: "RL-PEK", category: "bar" },
  { id: "2", name: "Red Label bottle", barcode: "890124", inventorySkuCode: "RL-BTL", category: "bar" },
  { id: "3", name: "Ema Datshi", barcode: null, inventorySkuCode: null, category: "restaurant" },
];

describe("pos-scan", () => {
  it("resolves exact barcode before name contains", () => {
    const hit = resolvePosScanHit(menu, "890124");
    assert.equal(hit?.id, "2");
  });

  it("resolves exact SKU", () => {
    const hit = resolvePosScanHit(menu, "rl-pek");
    assert.equal(hit?.id, "1");
  });

  it("searches across categories when a query is present", () => {
    const hits = filterPosScanItems(menu, "red", "restaurant");
    assert.equal(hits.length, 2);
  });
});

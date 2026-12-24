import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  catalogDraftsFromBarMenu,
  parseBottleMlFromLabel,
  pourMlFromServeName,
} from "./index.js";

describe("parseBottleMlFromLabel", () => {
  it("reads whisky, beer can, and litre bottles", () => {
    assert.equal(parseBottleMlFromLabel("K5 Himalayan Whisky (750 ml)"), 750);
    assert.equal(parseBottleMlFromLabel("Druk 11000 Strong Beer (500 ml Can)"), 500);
    assert.equal(parseBottleMlFromLabel("Mineral Water (1 L Bottle)"), 1000);
    assert.equal(parseBottleMlFromLabel("Johnnie Walker Black Label (1000 ml)"), 1000);
  });

  it("ignores a 30 ml peg suffix", () => {
    assert.equal(parseBottleMlFromLabel("K5 Himalayan Whisky (750 ml) · 30 ml"), 750);
    assert.equal(pourMlFromServeName("K5 Himalayan Whisky (750 ml) · 30 ml"), 30);
    assert.equal(pourMlFromServeName("Zumzin Peach Wine (750 ml) · 150 ml"), 150);
  });
});

describe("catalogDraftsFromBarMenu", () => {
  it("builds spirit ml ledgers and beer/mixer bottle ledgers, skips cafe", () => {
    const drafts = catalogDraftsFromBarMenu([
      {
        name: "K5 Himalayan Whisky (750 ml)",
        category: "Bhutanese Whisky",
        station: "bar",
        sellSize: "bottle",
        inventorySkuCode: "BT-K5-750",
        netPrice: 2400,
      },
      {
        name: "K5 Himalayan Whisky (750 ml) · 30 ml",
        category: "Bhutanese Whisky",
        station: "bar",
        sellSize: "pek",
        inventorySkuCode: "BT-K5-750",
        netPrice: 140,
      },
      {
        name: "Druk Lager Beer (500 ml Can)",
        category: "Bhutanese Beer",
        station: "bar",
        sellSize: "bottle",
        inventorySkuCode: "BT-DRUK-LAGER-500",
        netPrice: 160,
      },
      {
        name: "Coca-Cola / Sprite / Fanta (330 ml Can)",
        category: "Mixers & Soft Drinks",
        station: "bar",
        sellSize: "bottle",
        inventorySkuCode: "MX-COKE-330",
        netPrice: 90,
      },
      {
        name: "Cappuccino / Latte",
        category: "Cafe, Tea & Coffee",
        station: "bar",
        sellSize: null,
        inventorySkuCode: "CF-CAPPUCCINO",
        netPrice: 210,
      },
      {
        name: "Chicken Momo (8 pcs)",
        category: "Momo & Snacks",
        station: "kitchen",
        sellSize: null,
        inventorySkuCode: "SN-MOMO-CHK",
        netPrice: 280,
      },
    ]);
    assert.equal(drafts.length, 3);
    const k5 = drafts.find((d) => d.code === "BT-K5-750");
    assert.ok(k5);
    assert.equal(k5.baseUom, "ml");
    assert.equal(k5.packSizeMl, 750);
    assert.equal(k5.pourMl, 30);
    assert.equal(k5.pegPriceNu, 140);
    assert.equal(k5.sellPriceNu, 2400);
    assert.equal(k5.barGroup, "whisky");
    const beer = drafts.find((d) => d.code === "BT-DRUK-LAGER-500");
    assert.ok(beer);
    assert.equal(beer.baseUom, "ea");
    assert.equal(beer.packSizeMl, 500);
    assert.equal(beer.barGroup, "beer");
    const coke = drafts.find((d) => d.code === "MX-COKE-330");
    assert.ok(coke);
    assert.equal(coke.baseUom, "ea");
    assert.equal(coke.barGroup, "other");
  });

  it("reads Smirnoff as vodka even when the category lists rum", () => {
    const drafts = catalogDraftsFromBarMenu([
      {
        name: "Smirnoff Red Vodka (1000 ml)",
        category: "Duty Free Vodka, Gin & Rum",
        station: "bar",
        sellSize: "bottle",
        inventorySkuCode: "DF-SMIRNOFF-1000",
        netPrice: 3200,
      },
    ]);
    assert.equal(drafts[0]?.barGroup, "vodka");
  });
});

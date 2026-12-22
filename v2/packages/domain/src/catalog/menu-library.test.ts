import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BHUTAN_MENU_LIBRARY,
  libraryEntryOnMenu,
  menuLibraryEntry,
  normalizeMenuName,
} from "./menu-library.js";
import { BHUTAN_FOOD_MENU_CATALOG } from "./bhutan-food-menu.js";
import { BHUTAN_LIQUOR_CATALOG } from "./bhutan-liquor-catalog.js";

describe("Bhutan menu library", () => {
  test("keys are unique", () => {
    const keys = BHUTAN_MENU_LIBRARY.map((e) => e.key);
    assert.equal(new Set(keys).size, keys.length);
  });

  test("every food item and every bottle is present; pegs only where a peg price exists", () => {
    const pegs = BHUTAN_LIQUOR_CATALOG.filter((l) => l.pegMl && (l.defaultPegPrice ?? 0) > 0).length;
    assert.equal(
      BHUTAN_MENU_LIBRARY.length,
      BHUTAN_FOOD_MENU_CATALOG.length + BHUTAN_LIQUOR_CATALOG.length + pegs,
    );
  });

  test("bar rows carry sell size + stock SKU (menu.upsert rule)", () => {
    for (const e of BHUTAN_MENU_LIBRARY.filter((x) => x.kind === "drink")) {
      assert.ok(e.sellSize, e.key);
      assert.ok(e.inventorySkuCode, e.key);
      assert.equal(e.category, "bar");
    }
  });

  test("peg and bottle share the liquor SKU", () => {
    const peg = menuLibraryEntry("BT-K5-750:peg");
    const bottle = menuLibraryEntry("BT-K5-750:bottle");
    assert.ok(peg && bottle);
    assert.equal(peg.inventorySkuCode, "BT-K5-750");
    assert.equal(bottle.inventorySkuCode, "BT-K5-750");
    assert.equal(peg.name, "K5 Himalayan Whisky (750 ml) · 30 ml");
  });

  test("prices are positive Nu", () => {
    for (const e of BHUTAN_MENU_LIBRARY) assert.ok(e.netPrice > 0, e.key);
  });

  test("on-menu match by library key or by hand-typed same name", () => {
    const ema = menuLibraryEntry("BT-EMA")!;
    assert.equal(
      libraryEntryOnMenu(ema, { catalogSkus: new Set(), names: new Set([normalizeMenuName("  ema   DATSHI ")]) }),
      true,
    );
    assert.equal(libraryEntryOnMenu(ema, { catalogSkus: new Set(["BT-EMA"]), names: new Set() }), true);
    assert.equal(libraryEntryOnMenu(ema, { catalogSkus: new Set(), names: new Set(["kewa datshi"]) }), false);
  });
});

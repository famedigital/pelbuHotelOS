import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { rateCardCodeFromName } from "./rate-card-code.js";

describe("rateCardCodeFromName", () => {
  test("short readable code from the card name", () => {
    assert.equal(rateCardCodeFromName("silverine-int"), "SILVER-INT");
    assert.equal(rateCardCodeFromName("Silverpine International"), "SILVER-INTL");
    assert.equal(rateCardCodeFromName("Druk Holidays Pvt Ltd rate card"), "DRUK-HOL");
    assert.equal(rateCardCodeFromName("Agent 7 special MoU"), "AGENT-7-SPL");
  });

  test("filler-only and empty names still produce a code", () => {
    assert.equal(rateCardCodeFromName("The Rate Card"), "THE-RATE-CARD");
    assert.equal(rateCardCodeFromName("   "), "CARD");
  });

  test("unique against existing codes (case-insensitive)", () => {
    assert.equal(rateCardCodeFromName("Silverpine International", ["silver-intl"]), "SILVER-INTL-2");
    assert.equal(
      rateCardCodeFromName("Silverpine International", ["SILVER-INTL", "SILVER-INTL-2"]),
      "SILVER-INTL-3",
    );
  });

  test("never longer than 20 characters", () => {
    const code = rateCardCodeFromName("Supercalifragilistic Extraordinary Magnificent Holidays", [
      "SUPERC-EXTRAO-MAGNIF",
    ]);
    assert.ok(code.length <= 20, code);
    assert.match(code, /-2$/);
  });
});

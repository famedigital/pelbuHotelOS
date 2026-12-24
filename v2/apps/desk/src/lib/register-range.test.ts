import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDaysIso, boundsForHorizon, minNumMatch, textMatch } from "./register-range.ts";

describe("register range", () => {
  it("builds today / week / month bounds", () => {
    assert.deepEqual(boundsForHorizon("today", "2026-12-24"), { from: "2026-12-24", to: "2026-12-24" });
    assert.deepEqual(boundsForHorizon("week", "2026-12-24"), { from: "2026-12-18", to: "2026-12-24" });
    assert.deepEqual(boundsForHorizon("month", "2026-12-24"), { from: "2026-12-01", to: "2026-12-24" });
    assert.deepEqual(boundsForHorizon("all", "2026-12-24"), { from: "", to: "" });
  });

  it("steps ISO days in Thimphu", () => {
    assert.equal(addDaysIso("2026-12-01", -1), "2026-11-30");
  });

  it("filters text and min numbers", () => {
    assert.equal(textMatch("Dorji Traders", "dorji"), true);
    assert.equal(textMatch("INV-1", "xyz"), false);
    assert.equal(minNumMatch(120, "100"), true);
    assert.equal(minNumMatch(80, "100"), false);
    assert.equal(minNumMatch(80, ""), true);
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import { NATIONALITIES, canonicalNationality, searchNationalities } from "./nationalities";

test("empty search lists the common Bhutan-desk nationalities first", () => {
  assert.deepEqual(searchNationalities("", 3), ["Bhutanese", "Indian", "Bangladeshi"]);
});

test("prefix matches rank before word and substring matches", () => {
  const r = searchNationalities("ind", 3);
  assert.equal(r[0], "Indian");
  assert.ok(r.includes("Indonesian"));
  assert.equal(searchNationalities("south")[0], "South African");
  assert.ok(searchNationalities("korea").includes("Korean (South)"));
});

test("typed value snaps to the list spelling, unknown text is kept", () => {
  assert.equal(canonicalNationality("  bhutanese "), "Bhutanese");
  assert.equal(canonicalNationality("Klingon"), "Klingon");
});

test("list has no duplicates", () => {
  assert.equal(new Set(NATIONALITIES).size, NATIONALITIES.length);
});

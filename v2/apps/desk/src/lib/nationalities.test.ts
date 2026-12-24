import assert from "node:assert/strict";
import test from "node:test";
import {
  NATIONALITIES,
  NATIONALITY_RECORDS,
  canonicalNationality,
  flagForNationality,
  searchNationalities,
  searchNationalityRecords,
} from "./nationalities";

test("empty search lists every nationality with Bhutan-desk commons first", () => {
  assert.deepEqual(searchNationalities("", 3), ["Bhutanese", "Indian", "Bangladeshi"]);
  assert.equal(searchNationalityRecords("").length, NATIONALITY_RECORDS.length);
  assert.ok(NATIONALITY_RECORDS.length >= 190);
});

test("prefix matches rank before word and substring matches", () => {
  const r = searchNationalities("ind", 3);
  assert.equal(r[0], "Indian");
  assert.ok(r.includes("Indonesian"));
  assert.equal(searchNationalities("south")[0], "South African");
  assert.ok(searchNationalities("korea").includes("Korean (South)"));
});

test("search matches country name and ISO code", () => {
  assert.equal(searchNationalities("bhutan")[0], "Bhutanese");
  assert.equal(searchNationalities("BT")[0], "Bhutanese");
  assert.ok(searchNationalities("united states").includes("American"));
});

test("typed value snaps to the list spelling, unknown text is kept", () => {
  assert.equal(canonicalNationality("  bhutanese "), "Bhutanese");
  assert.equal(canonicalNationality("Bhutan"), "Bhutanese");
  assert.equal(canonicalNationality("BT"), "Bhutanese");
  assert.equal(canonicalNationality("Klingon"), "Klingon");
  assert.equal(canonicalNationality("International"), "International");
});

test("flags resolve from demonym, country, or ISO", () => {
  assert.equal(flagForNationality("Bhutanese"), "🇧🇹");
  assert.equal(flagForNationality("India"), "🇮🇳");
  assert.equal(flagForNationality("JP"), "🇯🇵");
  assert.equal(flagForNationality("International"), "🏳️");
});

test("list has no duplicate demonyms or ISO codes", () => {
  assert.equal(new Set(NATIONALITIES).size, NATIONALITIES.length);
  assert.equal(new Set(NATIONALITY_RECORDS.map((r) => r.iso2)).size, NATIONALITY_RECORDS.length);
});

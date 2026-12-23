import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dietSummary,
  hasAllergy,
  normalizeClockTime,
  normalizeDietTags,
  stayCoversOn,
  stayPaxCount,
} from "./stay-logistics.js";

test("normalizeDietTags dedupes, drops unknown and puts allergies first", () => {
  assert.deepEqual(normalizeDietTags(["vegan", "nut_allergy", "vegan", "kosher"]), ["nut_allergy", "vegan"]);
});

test("dietSummary joins labels and the allergy note", () => {
  assert.equal(dietSummary(["vegetarian", "nut_allergy"], "no cashew"), "Nut allergy · Vegetarian — no cashew");
  assert.equal(dietSummary([], "  "), "");
  assert.equal(dietSummary([], "Shellfish allergy"), "Shellfish allergy");
});

test("hasAllergy flags allergy tags or an allergy note", () => {
  assert.equal(hasAllergy(["vegan"], null), false);
  assert.equal(hasAllergy(["seafood_allergy"], null), true);
  assert.equal(hasAllergy([], "severe peanut ALLERGY"), true);
});

test("normalizeClockTime accepts H:MM / HH.MM and rejects junk", () => {
  assert.equal(normalizeClockTime("9:05"), "09:05");
  assert.equal(normalizeClockTime("14.30"), "14:30");
  assert.equal(normalizeClockTime("25:00"), "");
  assert.equal(normalizeClockTime("noon"), "");
});

test("stayPaxCount uses recorded pax, else an estimated default", () => {
  assert.deepEqual(stayPaxCount(3, 1), { adults: 3, children: 1, known: true });
  assert.deepEqual(stayPaxCount(null, null), { adults: 2, children: 0, known: false });
  assert.deepEqual(stayPaxCount(0, 0), { adults: 2, children: 0, known: false });
});

test("stayCoversOn: breakfast follows the previous night, none on arrival morning", () => {
  const base = { checkIn: "2026-12-20", checkOut: "2026-12-22", pax: 2, planForNight: () => "MAP" as const };
  assert.deepEqual(stayCoversOn({ ...base, date: "2026-12-20" }), { breakfast: 0, lunch: 0, dinner: 2 });
  assert.deepEqual(stayCoversOn({ ...base, date: "2026-12-21" }), { breakfast: 2, lunch: 0, dinner: 2 });
  assert.deepEqual(stayCoversOn({ ...base, date: "2026-12-22" }), { breakfast: 2, lunch: 0, dinner: 0 });
  assert.deepEqual(stayCoversOn({ ...base, date: "2026-12-23" }), { breakfast: 0, lunch: 0, dinner: 0 });
});

test("stayCoversOn honours a mid-stay plan change", () => {
  const plan = (n: string) => (n === "2026-12-20" ? ("EP" as const) : ("AP" as const));
  const r = stayCoversOn({ date: "2026-12-21", checkIn: "2026-12-20", checkOut: "2026-12-23", pax: 3, planForNight: plan });
  assert.deepEqual(r, { breakfast: 0, lunch: 3, dinner: 3 });
});

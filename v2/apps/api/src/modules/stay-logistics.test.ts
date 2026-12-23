import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyLogistics, logisticsPatchSchema, mergeLogistics } from "./stay-logistics.js";

test("mergeLogistics keeps untouched fields and clears on null / blank", () => {
  const prev = { ...emptyLogistics(), guideName: "Karma", driverName: "Sonam", arrivalFlight: "KB 540" };
  const next = mergeLogistics(prev, { driverName: null, arrivalFlight: "  ", pickupPoint: " Paro airport " });
  assert.equal(next.guideName, "Karma");
  assert.equal(next.driverName, null);
  assert.equal(next.arrivalFlight, null);
  assert.equal(next.pickupPoint, "Paro airport");
});

test("mergeLogistics normalizes clock times and diet tags", () => {
  const next = mergeLogistics(emptyLogistics(), {
    arrivalTime: "9:05",
    departureTime: "",
    dietTags: ["vegan", "nut_allergy", "vegan", "unknown"],
  });
  assert.equal(next.arrivalTime, "09:05");
  assert.equal(next.departureTime, null);
  assert.deepEqual(next.dietTags, ["nut_allergy", "vegan"]);
});

test("logisticsPatchSchema rejects bad times and unknown keys", () => {
  assert.equal(logisticsPatchSchema.safeParse({ arrivalTime: "25:99" }).success, false);
  assert.equal(logisticsPatchSchema.safeParse({ roomNo: "101" }).success, false);
  assert.equal(logisticsPatchSchema.safeParse({ arrivalTime: "14:30", guideName: "Pema" }).success, true);
});

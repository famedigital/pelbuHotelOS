import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  occupancyCodeFromAdults,
  stayOccupancyCode,
  withOccupancyLabel,
} from "./stay-occupancy.ts";

describe("stay occupancy labels", () => {
  it("maps 1 adult to SGL and 2 adults to DBL", () => {
    assert.equal(occupancyCodeFromAdults(1), "SGL");
    assert.equal(occupancyCodeFromAdults(2), "DBL");
    assert.equal(stayOccupancyCode({ adults: 1 }), "SGL");
    assert.equal(stayOccupancyCode({ adults: 2 }), "DBL");
  });

  it("keeps 3+ adults on the double band", () => {
    assert.equal(occupancyCodeFromAdults(3), "DBL");
  });

  it("does not invent occupancy when adults are missing", () => {
    assert.equal(occupancyCodeFromAdults(null), null);
    assert.equal(occupancyCodeFromAdults(undefined), null);
    assert.equal(occupancyCodeFromAdults(0), null);
    assert.equal(stayOccupancyCode({}), null);
  });

  it("appends SGL/DBL to room labels", () => {
    assert.equal(withOccupancyLabel("C1-101 · Cottage", 2), "C1-101 · Cottage · DBL");
    assert.equal(withOccupancyLabel("201", 1), "201 · SGL");
    assert.equal(withOccupancyLabel("—", 2), "DBL");
    assert.equal(withOccupancyLabel("201", null), "201");
  });
});

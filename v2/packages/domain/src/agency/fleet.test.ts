import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sortAgencyFleet } from "./fleet.js";

describe("agency fleet", () => {
  it("driver_sort_preferred_first", () => {
    const sorted = sortAgencyFleet([
      { preferred: false, label: "Karma", status: "active" },
      { preferred: true, label: "Tashi", status: "active" },
      { preferred: false, label: "Pema", status: "inactive" },
    ]);
    assert.deepEqual(
      sorted.map((d) => d.label),
      ["Tashi", "Karma", "Pema"],
    );
  });

  it("vehicle_sort_preferred_first", () => {
    const sorted = sortAgencyFleet([
      { preferred: false, label: "BP-2-B9999", status: "active" },
      { preferred: true, label: "BP-1-A1234", status: "active" },
      { preferred: true, label: "BP-0-Z0001", status: "inactive" },
    ]);
    assert.deepEqual(
      sorted.map((v) => v.label),
      ["BP-1-A1234", "BP-2-B9999", "BP-0-Z0001"],
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sortAgencyGuides } from "./guides.js";

describe("agency guides", () => {
  it("guide_sort_preferred_first", () => {
    const sorted = sortAgencyGuides([
      { preferred: false, fullName: "Karma", status: "active" },
      { preferred: true, fullName: "Dorji", status: "active" },
      { preferred: false, fullName: "Pema", status: "inactive" },
      { preferred: true, fullName: "Sonam", status: "inactive" },
    ]);
    assert.deepEqual(
      sorted.map((g) => g.fullName),
      ["Dorji", "Karma", "Sonam", "Pema"],
    );
  });
});

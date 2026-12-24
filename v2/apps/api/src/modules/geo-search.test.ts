import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fallbackPlaceQueries, parseNominatimHits } from "./geo-search.js";

describe("parseNominatimHits", () => {
  it("keeps named places with real coordinates", () => {
    const hits = parseNominatimHits([
      {
        place_id: 11,
        display_name: "Punatsangchu Cottages, Bhutan",
        lat: "27.5",
        lon: "89.8",
      },
    ]);
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.label, "Punatsangchu Cottages, Bhutan");
    assert.equal(hits[0]?.lat, 27.5);
    assert.equal(hits[0]?.lng, 89.8);
  });

  it("builds Bhutan fallbacks when the typed hotel name is missing from the map", () => {
    const queries = fallbackPlaceQueries("Punatsangchu Cottages", "Wangdue Phodrang");
    assert.ok(queries.includes("Punatsangchu Cottages Bhutan"));
    assert.ok(queries.includes("cottages Wangdue Phodrang Bhutan"));
  });

  it("keeps a short hotel name searchable before the town fallback", () => {
    const queries = fallbackPlaceQueries("Pelbu Suite", "Thimphu");
    assert.ok(queries.includes("Pelbu Suite Bhutan"));
    assert.ok(queries.includes("Pelbu Suite Thimphu Bhutan"));
  });

  it("drops rows without a name or coordinates", () => {
    const hits = parseNominatimHits([
      { place_id: 1, display_name: "", lat: "27.5", lon: "89.8" },
      { place_id: 2, display_name: "Nowhere", lat: "x", lon: "89.8" },
      { display_name: "Bad range", lat: "120", lon: "89.8" },
    ]);
    assert.equal(hits.length, 0);
  });
});

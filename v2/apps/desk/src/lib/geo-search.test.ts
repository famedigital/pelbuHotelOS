import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { osmPinEmbedUrl } from "./geo-search";

describe("osmPinEmbedUrl", () => {
  it("pins the chosen coordinates on the OpenStreetMap embed", () => {
    const url = osmPinEmbedUrl(27.4728, 89.6393);
    assert.match(url, /marker=27\.4728%2C89\.6393/);
    assert.match(url, /openstreetmap\.org\/export\/embed\.html/);
  });
});

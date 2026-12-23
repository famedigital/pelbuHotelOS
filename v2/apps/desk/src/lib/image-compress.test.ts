import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fitWithin, formatBytes } from "./image-compress";

describe("image-compress", () => {
  it("scales the long edge down to maxEdge and keeps aspect", () => {
    assert.deepEqual(fitWithin(4032, 3024, 1600), { width: 1600, height: 1200 });
    assert.deepEqual(fitWithin(3024, 4032, 1600), { width: 1200, height: 1600 });
  });

  it("never upscales small photos", () => {
    assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
  });

  it("formats sizes for staff", () => {
    assert.equal(formatBytes(900), "900 B");
    assert.equal(formatBytes(86_000), "84 KB");
    assert.equal(formatBytes(3_500_000), "3.3 MB");
  });
});

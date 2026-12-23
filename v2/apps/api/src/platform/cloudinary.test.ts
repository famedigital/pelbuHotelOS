import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readCloudinaryConfig, signedImageUrl, signParams } from "./cloudinary.js";

describe("cloudinary signing", () => {
  it("matches Cloudinary's documented API signature example", () => {
    const sig = signParams(
      {
        eager: "w_400,h_300,c_pad|w_260,h_200,c_crop",
        public_id: "sample_image",
        timestamp: 1315060510,
      },
      "abcd",
    );
    assert.equal(sig, "bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("skips empty params when signing", () => {
    assert.equal(
      signParams({ a: "1", b: "", timestamp: 5 }, "s"),
      signParams({ a: "1", timestamp: 5 }, "s"),
    );
  });

  it("builds an authenticated URL with an 8-char url-safe signature", () => {
    const url = signedImageUrl(
      { cloudName: "demo", apiKey: "k", apiSecret: "secret" },
      { publicId: "hos-v2/p/guest-docs/b/x1", version: 1700000000, format: "jpg" },
      "c_fill,w_240,h_320",
    );
    assert.match(
      url,
      /^https:\/\/res\.cloudinary\.com\/demo\/image\/authenticated\/s--[A-Za-z0-9_-]{8}--\/c_fill,w_240,h_320\/v1700000000\/hos-v2\/p\/guest-docs\/b\/x1\.jpg$/,
    );
  });

  it("reads split env vars or CLOUDINARY_URL", () => {
    assert.deepEqual(
      readCloudinaryConfig({ CLOUDINARY_CLOUD_NAME: "c", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s" }),
      { cloudName: "c", apiKey: "k", apiSecret: "s" },
    );
    assert.deepEqual(readCloudinaryConfig({ CLOUDINARY_URL: "cloudinary://k2:s2@c2" }), {
      cloudName: "c2",
      apiKey: "k2",
      apiSecret: "s2",
    });
    assert.equal(readCloudinaryConfig({}), null);
  });
});

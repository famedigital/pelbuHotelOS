import assert from "node:assert/strict";
import test from "node:test";
import { resolveHotelLogoSrc } from "./hotel-letterhead.ts";
import { PUNATSHANGCHU_STATIONERY } from "./punatshangchu-invoice.ts";

test("Cottage paper uses the PDF stationery logo; other hotels keep the Settings upload", () => {
  assert.equal(
    resolveHotelLogoSrc({ logoUrl: "", slug: "demo-hotel", name: "Demo Hotel" }),
    "",
  );
  assert.equal(
    resolveHotelLogoSrc({
      logoUrl: "https://cdn.example.bt/logo.png",
      slug: "demo-hotel",
      name: "Demo Hotel",
    }),
    "https://cdn.example.bt/logo.png",
  );
  assert.equal(
    resolveHotelLogoSrc({
      logoUrl: "",
      slug: "punatshangchu-cottages",
      name: "Punatshangchu Cottages",
    }),
    PUNATSHANGCHU_STATIONERY.logoSrc,
  );
  assert.equal(
    resolveHotelLogoSrc({
      logoUrl: "https://cdn.example.bt/logo.png",
      slug: "punatshangchu-cottages",
      name: "Punatshangchu Cottages",
    }),
    PUNATSHANGCHU_STATIONERY.logoSrc,
  );
});

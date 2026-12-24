import assert from "node:assert/strict";
import test from "node:test";
import { resolveHotelLogoSrc } from "./hotel-letterhead.ts";
import { PUNATSHANGCHU_STATIONERY } from "./punatshangchu-invoice.ts";

test("Settings and bills use the cottages stationery logo when profile logo is empty", () => {
  assert.equal(
    resolveHotelLogoSrc({ logoUrl: "", slug: "demo-hotel", name: "Demo Hotel" }),
    "",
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
    "https://cdn.example.bt/logo.png",
  );
});

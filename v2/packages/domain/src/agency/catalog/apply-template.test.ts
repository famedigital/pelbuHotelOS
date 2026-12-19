import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyTripTemplate, listPlatformTripTemplates } from "./apply-template.js";
import { canPlaceInnoraHold, validateDualStayCreate } from "./stay-source.js";
import { hotelsByDzongkhag } from "./index.js";

describe("trips studio catalog", () => {
  it("lists_solo_road_template", () => {
    const list = listPlatformTripTemplates();
    assert.equal(list.length, 1);
    assert.equal(list[0]!.slug, "solo-road-west-central");
    assert.equal(list[0]!.dayCount, 10);
  });

  it("apply_template_expands_days_and_stays", () => {
    const applied = applyTripTemplate("solo-road-west-central", "2026-12-01");
    assert.equal(applied.days.length, 10);
    assert.equal(applied.days[0]!.date, "2026-12-01");
    assert.equal(applied.days[0]!.overnightDzongkhag, "Thimphu");
    assert.equal(applied.endDate, "2026-12-10");
    assert.equal(applied.stayPlans.length, 6);
    assert.equal(applied.stayPlans[0]!.checkIn, "2026-12-01");
    assert.equal(applied.stayPlans[0]!.checkOut, "2026-12-04");
    assert.ok(applied.landSellChh > 0);
    assert.ok(applied.sdfSellChh > 0);
    assert.ok(applied.budgetLines.some((b) => b.kind === "sdf" && b.isClientVisible));
  });

  it("dual_stay_innora_requires_property", () => {
    const bad = validateDualStayCreate({
      source: "innora",
      propertyName: "Pelbu",
      checkIn: "2026-12-01",
      checkOut: "2026-12-03",
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.code, "INNORA_REQUIRES_PROPERTY");

    const good = validateDualStayCreate({
      source: "innora",
      propertyId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      propertyName: "Pelbu Suites",
      checkIn: "2026-12-01",
      checkOut: "2026-12-03",
      dzongkhag: "Thimphu",
    });
    assert.equal(good.ok, true);
    if (good.ok) {
      assert.equal(good.holdStatus, "planned");
      assert.equal(canPlaceInnoraHold(good.source, good.propertyId), true);
    }
  });

  it("dual_stay_catalog_forbids_innora_hold", () => {
    const good = validateDualStayCreate({
      source: "catalog",
      catalogHotelId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      propertyName: "Central Hotel",
      checkIn: "2026-12-01",
      checkOut: "2026-12-02",
      dzongkhag: "Chhukha",
    });
    assert.equal(good.ok, true);
    if (good.ok) {
      assert.equal(good.holdStatus, "external");
      assert.equal(good.propertyId, null);
      assert.equal(canPlaceInnoraHold(good.source, good.propertyId), false);
    }
  });

  it("hotels_by_dzongkhag_paro", () => {
    const paro = hotelsByDzongkhag("Paro");
    assert.ok(paro.length >= 1);
    assert.ok(paro.every((h) => h.city === "Paro" || h.dzongkhag === "Paro"));
  });
});

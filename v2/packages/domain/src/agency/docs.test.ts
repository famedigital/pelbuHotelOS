import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFieldPackHtml,
  buildGuestLetterHtml,
  buildHotelVoucherHtml,
  buildItineraryHtml,
  buildReceiptPackHtml,
} from "./docs.js";

describe("agency docs", () => {
  it("build_itinerary_html_escapes", () => {
    const html = buildItineraryHtml({
      code: "TRP-2026-0001",
      clientName: "A & B <FIT>",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      days: [
        {
          dayIndex: 0,
          date: "2026-12-01",
          title: "Arrive",
          narrative: "Land <PBH>",
        },
      ],
    });
    assert.match(html, /A &amp; B &lt;FIT&gt;/);
    assert.match(html, /Land &lt;PBH&gt;/);
    assert.match(html, /TRP-2026-0001/);
  });

  it("guest_letter_shows_land_and_sdf_not_room_numbers", () => {
    const html = buildGuestLetterHtml({
      code: "TRP-2026-0010",
      clientName: "Martin",
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      paxAdults: 1,
      paxChildren: 0,
      landSellChh: 17_228_400,
      sdfSellChh: 8_400_000,
      vehicleLabel: "Kia Seltos",
      days: [
        {
          dayIndex: 0,
          date: "2026-12-01",
          title: "Phuentsholing → Thimphu",
          narrative: "Road day",
          overnightDzongkhag: "Thimphu",
        },
      ],
      stays: [
        {
          propertyName: "Pelbu Suites",
          checkIn: "2026-12-01",
          checkOut: "2026-12-04",
          mealPlan: "MAP",
          source: "innora",
        },
        {
          propertyName: "Central Hotel",
          checkIn: "2026-12-10",
          checkOut: "2026-12-11",
          mealPlan: "MAP",
          source: "catalog",
        },
      ],
    });
    assert.match(html, /Land package/);
    assert.match(html, /SDF/);
    assert.match(html, /External · no live inventory/);
    assert.match(html, /no room numbers/i);
    assert.doesNotMatch(html, /Room no\./);
  });

  it("voucher_can_show_room_ops_field_omits_rates", () => {
    const voucher = buildHotelVoucherHtml({
      tripCode: "TRP-1",
      clientName: "Guest",
      propertyName: "Pelbu",
      checkIn: "2026-12-01",
      checkOut: "2026-12-03",
      mealPlan: "MAP",
      roomsCount: 1,
      roomTypeName: "Deluxe",
      confirmationNo: "TRP-1-ABCD",
      roomNumbers: ["503"],
      source: "innora",
      holdStatus: "held",
      showRates: true,
      nightlyNetChh: 560_000,
    });
    assert.match(voucher, /503/);
    assert.match(voucher, /Nightly net/);

    const field = buildFieldPackHtml({
      tripCode: "TRP-1",
      clientName: "Guest",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      days: [
        {
          dayIndex: 0,
          date: "2026-12-01",
          title: "Arrive",
          narrative: "OK",
        },
      ],
      stays: [
        {
          propertyName: "Pelbu",
          checkIn: "2026-12-01",
          checkOut: "2026-12-03",
          mealPlan: "MAP",
        },
      ],
    });
    assert.match(field, /No rates on this pack/);
    assert.doesNotMatch(field, /Nightly net/);
    assert.doesNotMatch(field, /Nu /);
  });

  it("receipt_shows_balance", () => {
    const html = buildReceiptPackHtml({
      tripCode: "TRP-1",
      clientName: "Guest",
      landSellChh: 100_000,
      sdfSellChh: 50_000,
      paidChh: 40_000,
    });
    assert.match(html, /Balance/);
  });
});

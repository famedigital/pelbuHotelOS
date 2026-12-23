import assert from "node:assert/strict";
import test from "node:test";
import { renderRegistrationCardHtml, type RegCardInput } from "./registration-card-print";

const base: RegCardInput = {
  hotel: {
    name: "Pelbu Suites",
    address: "Thimphu",
    phone: "+975 2 000000",
    email: "",
    logoUrl: "",
    tpn: "",
    checkInTime: "13:00",
    checkOutTime: "11:00",
  },
  confirmationNo: "PS-2026-00042",
  guestName: "Mr. <Smith>",
  guestPhone: "",
  guestEmail: "",
  nationality: "American",
  passportOrCid: "X1234567",
  roomNumber: "301",
  roomType: "DLX-K",
  checkIn: "2026-12-24",
  checkOut: "2026-12-26",
  nights: 2,
  adults: 2,
  children: 0,
  mealPlan: "CP",
  companions: [{ name: "Mrs. Smith", passportOrCid: "", nationality: "American" }],
  agencyName: "AD-Atlas Discovery Gateways",
  groupName: "Smith party",
  guide: "Karma",
  driver: "",
  arrival: "",
  departure: "",
  agencyBilled: true,
  printedAt: new Date("2026-12-23T06:00:00Z"),
};

test("card shows stay details, both guests, and escapes user text", () => {
  const html = renderRegistrationCardHtml(base);
  assert.ok(html.includes("PS-2026-00042"));
  assert.ok(html.includes("Mr. &lt;Smith&gt;"));
  assert.ok(!html.includes("<Smith>"));
  assert.ok(html.includes("Mrs. Smith"));
  assert.ok(html.includes("301 · DLX-K"));
});

test("policy uses the hotel's check-in/out times and the agency billing rule", () => {
  const html = renderRegistrationCardHtml(base);
  assert.ok(html.includes("from 13:00"));
  assert.ok(html.includes("by 11:00"));
  assert.ok(html.includes("billed to your tour operator"));
  assert.ok(html.includes("Please do not"));
  const direct = renderRegistrationCardHtml({ ...base, agencyBilled: false, agencyName: null });
  assert.ok(direct.includes("5% GST"));
});

import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  compareRange,
  daysInclusive,
  deltaPct,
  departmentForLine,
  flashWindows,
  fiscalYearLabel,
  fiscalYearStart,
  isIsoDate,
  presetRange,
  reportTierAllowed,
  reportToCsv,
  thimphuToday,
} from "./index.js";

describe("report ranges", () => {
  it("fiscal year runs 1 Jul – 30 Jun", () => {
    assert.equal(fiscalYearStart("2026-12-23"), "2026-07-01");
    assert.equal(fiscalYearStart("2027-06-30"), "2026-07-01");
    assert.equal(fiscalYearStart("2027-07-01"), "2027-07-01");
    assert.equal(fiscalYearLabel("2026-12-23"), "FY 2026-27");
  });

  it("presets", () => {
    const t = "2026-12-23";
    assert.deepEqual(presetRange("today", t), { from: t, to: t });
    assert.deepEqual(presetRange("yesterday", t), { from: "2026-12-22", to: "2026-12-22" });
    assert.deepEqual(presetRange("mtd", t), { from: "2026-12-01", to: t });
    assert.deepEqual(presetRange("last_month", t), { from: "2026-11-01", to: "2026-11-30" });
    assert.deepEqual(presetRange("ytd", t), { from: "2026-01-01", to: t });
    assert.deepEqual(presetRange("fytd", t), { from: "2026-07-01", to: t });
    assert.deepEqual(presetRange("last_fy", t), { from: "2025-07-01", to: "2026-06-30" });
    assert.deepEqual(presetRange("last_7", t), { from: "2026-12-17", to: t });
    assert.equal(presetRange("last_month", "2027-03-05").to, "2027-02-28");
  });

  it("compare: prior same length, whole month → previous month, LY clamps 29 Feb", () => {
    assert.deepEqual(compareRange({ from: "2026-12-10", to: "2026-12-16" }, "prior"), {
      from: "2026-12-03",
      to: "2026-12-09",
    });
    assert.deepEqual(compareRange({ from: "2027-03-01", to: "2027-03-31" }, "prior"), {
      from: "2027-02-01",
      to: "2027-02-28",
    });
    assert.deepEqual(compareRange({ from: "2028-02-01", to: "2028-02-29" }, "ly"), {
      from: "2027-02-01",
      to: "2027-02-28",
    });
    assert.equal(compareRange({ from: "2026-12-01", to: "2026-12-01" }, "none"), null);
  });

  it("helpers", () => {
    assert.equal(daysInclusive({ from: "2026-12-01", to: "2026-12-31" }), 31);
    assert.equal(isIsoDate("2026-02-30"), false);
    assert.equal(isIsoDate("2026-12-23"), true);
    assert.equal(deltaPct(150, 100), 50);
    assert.equal(deltaPct(10, 0), null);
    assert.equal(thimphuToday(new Date("2026-12-23T19:30:00Z")), "2026-12-24");
  });
});

describe("report csv", () => {
  it("BOM, CRLF, quoting, injection guard, raw numbers, totals", () => {
    const csv = reportToCsv({
      preamble: ["Revenue · Pelbu"],
      columns: [
        { key: "name", label: "Name", type: "text" },
        { key: "amt", label: "Amount", type: "money", total: true },
      ],
      rows: [
        { name: 'Tashi "TD", Ltd', amt: 1234.5 },
        { name: "=HYPERLINK(1)", amt: -20 },
      ],
      totals: { name: "Total", amt: 1214.5 },
    });
    assert.ok(csv.startsWith("\uFEFF"));
    const lines = csv.slice(1).trimEnd().split("\r\n");
    assert.deepEqual(lines, [
      "Revenue · Pelbu",
      "Name,Amount",
      '"Tashi ""TD"", Ltd",1234.5',
      "'=HYPERLINK(1),-20",
      "Total,1214.5",
    ]);
  });
});

describe("report departments", () => {
  it("maps kinds and classes reversals by the reversed line", () => {
    assert.equal(departmentForLine("room", "Room · Deluxe · 2026-12-20"), "rooms");
    assert.equal(departmentForLine("fb", "MAP meal plan · 2026-12-20"), "fnb");
    assert.equal(departmentForLine("laundry", "Laundry"), "other_operated");
    assert.equal(departmentForLine("opening_balance", "Cutover"), "non_revenue");
    assert.equal(
      departmentForLine("adjustment", "Reversal · Night audit room · 2026-11-11 · duplicate"),
      "rooms",
    );
    assert.equal(
      departmentForLine("adjustment", "Reversal · MAP meal plan · 2026-12-20 · rate change"),
      "fnb",
    );
    assert.equal(
      departmentForLine(
        "adjustment",
        "Reversal · Room · EP · Rm 503 · sheet quote · Package rebuild · rate/meal change",
      ),
      "rooms",
    );
    assert.equal(departmentForLine("adjustment", "FOC complementary · Rm 506 · ledger heal"), "rooms");
    assert.equal(departmentForLine("weird", "Something else"), "misc");
    assert.equal(departmentForLine("damage", "Broken lamp"), "misc");
    assert.equal(departmentForLine("laundry", "Laundry · bag 4"), "other_operated");
  });
});

describe("report access", () => {
  it("tiers by desk role", () => {
    const gm = { role: "staff", deskRole: "gm" };
    const fo = { role: "staff", deskRole: "FO Manager" };
    const cashier = { role: "staff", deskRole: "cashier" };
    assert.equal(reportTierAllowed(gm, "finance"), true);
    assert.equal(reportTierAllowed(fo, "daily"), true);
    assert.equal(reportTierAllowed(fo, "finance"), false);
    assert.equal(reportTierAllowed(cashier, "daily"), false);
    assert.equal(reportTierAllowed({ role: "staff", deskRole: "storekeeper" }, "stock"), true);
    assert.equal(reportTierAllowed({ role: "hotel_desk" }, "daily"), false);
    assert.equal(reportTierAllowed({ role: "super_admin" }, "finance"), true);
  });
});

describe("night audit flash windows", () => {
  it("today, month and year to date, and the same day last year", () => {
    const w = flashWindows("2026-12-23");
    assert.deepEqual(w.today, { from: "2026-12-23", to: "2026-12-23" });
    assert.deepEqual(w.mtd, { from: "2026-12-01", to: "2026-12-23" });
    assert.deepEqual(w.ytd, { from: "2026-01-01", to: "2026-12-23" });
    assert.deepEqual(w.ly, { from: "2025-12-23", to: "2025-12-23" });
  });

  it("29 Feb compares to 28 Feb in a non-leap year", () => {
    assert.deepEqual(flashWindows("2028-02-29").ly, { from: "2027-02-28", to: "2027-02-28" });
  });
});

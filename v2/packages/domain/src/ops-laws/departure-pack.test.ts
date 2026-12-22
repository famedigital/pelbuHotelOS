import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDeparturePack,
  renderDeparturePackHtml,
  type DepartureStayInput,
} from "./departure-pack.js";

function stay(over: Partial<DepartureStayInput>): DepartureStayInput {
  return {
    stayId: "s",
    confirmationNo: "C-1",
    status: "checked_in",
    guestName: "Guest",
    roomNumber: "101",
    checkIn: "2026-12-20",
    checkOut: "2026-12-23",
    adults: 2,
    children: 0,
    bags: 2,
    groupId: null,
    groupName: null,
    agencyName: null,
    masterBalance: 0,
    personalBalance: 0,
    notes: "",
    ...over,
  };
}

test("only stays departing on the date, excluding cancelled / no-show / checked-out", () => {
  const pack = buildDeparturePack({
    date: "2026-12-23",
    groupMeta: {},
    stays: [
      stay({ stayId: "a" }),
      stay({ stayId: "b", checkOut: "2026-12-24" }),
      stay({ stayId: "c", status: "cancelled" }),
      stay({ stayId: "d", status: "no_show" }),
      stay({ stayId: "e", status: "checked_out" }),
    ],
  });
  assert.equal(pack.totals.rooms, 1);
  assert.equal(pack.sheets[0]!.rows[0]!.stayId, "a");
});

test("groups by party with guide meta first, FIT sheet last, rooms numeric-sorted", () => {
  const pack = buildDeparturePack({
    date: "2026-12-23",
    groupMeta: {
      g1: {
        name: "Druk Tour Party",
        agencyName: "Druk Asia",
        guideName: "Tshering",
        guideLicense: "TCR-9",
        guidePhone: "17000000",
        driverName: "Pema",
        vehicleNo: "BP-1-A1234",
      },
    },
    stays: [
      stay({ stayId: "f1", roomNumber: "305" }),
      stay({ stayId: "g10", groupId: "g1", roomNumber: "110", masterBalance: 9000, personalBalance: 350, bags: 3 }),
      stay({ stayId: "g9", groupId: "g1", roomNumber: "9", masterBalance: 9000, adults: 1, children: 1 }),
    ],
  });
  assert.equal(pack.sheets.length, 2);
  const g = pack.sheets[0]!;
  assert.equal(g.kind, "group");
  assert.equal(g.title, "Druk Tour Party");
  assert.deepEqual(
    g.rows.map((r) => r.roomNumber),
    ["9", "110"],
  );
  assert.equal(g.pax, 4);
  assert.equal(g.bags, 5);
  assert.equal(g.masterBalance, 18000);
  assert.equal(g.personalBalance, 350);
  assert.equal(g.personalOpenRooms, 1);
  assert.equal(pack.sheets[1]!.kind, "fit");
  assert.equal(pack.totals.personalOpenRooms, 1);
});

test("negative personal balance (guest credit) is not counted as due", () => {
  const pack = buildDeparturePack({
    date: "2026-12-23",
    groupMeta: {},
    stays: [stay({ personalBalance: -200 })],
  });
  assert.equal(pack.sheets[0]!.personalBalance, 0);
  assert.equal(pack.sheets[0]!.personalOpenRooms, 0);
});

test("html escapes guest text and renders empty state", () => {
  const pack = buildDeparturePack({
    date: "2026-12-23",
    groupMeta: {},
    stays: [stay({ guestName: "<script>x</script>" })],
  });
  const html = renderDeparturePackHtml(pack, "Hotel & Spa");
  assert.ok(html.includes("&lt;script&gt;x&lt;/script&gt;"));
  assert.ok(html.includes("Hotel &amp; Spa"));
  const empty = renderDeparturePackHtml(
    buildDeparturePack({ date: "2026-12-23", groupMeta: {}, stays: [] }),
    "H",
  );
  assert.ok(empty.includes("No departures scheduled."));
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countFollowUp,
  filterReservations,
  groupDisplayName,
  groupReservationEntries,
  isCheckoutUnpaid,
  reservationsToCsv,
  sumUnpaidNow,
  type ResStayLike,
} from "./reservations-list";

function stay(partial: Partial<ResStayLike> & Pick<ResStayLike, "id">): ResStayLike {
  return {
    guestName: "Guest",
    confirmationNo: "PS-1",
    roomNumber: "101",
    roomId: "r1",
    groupName: null,
    guestPhone: "",
    agencyName: null,
    source: "direct",
    status: "checked_in",
    checkIn: "2026-11-10",
    checkOut: "2026-11-12",
    ...partial,
  };
}

describe("reservations-list grouping", () => {
  const G = "9feac017-e21d-416b-b328-3ff7f58470f6";

  it("collapses a group into one entry at its first member's position", () => {
    const list = [
      stay({ id: "solo1", checkIn: "2026-12-20" }),
      stay({ id: "g1", groupId: G, groupName: "bhutan travel club", status: "confirmed", roomId: null, roomNumber: null }),
      stay({ id: "solo2" }),
      stay({ id: "g2", groupId: G, groupName: "bhutan travel club", status: "checked_in", checkOut: "2026-12-25" }),
    ];
    const out = groupReservationEntries(list);
    assert.deepEqual(
      out.map((e) => (e.kind === "stay" ? e.stay.id : `group:${e.members.length}`)),
      ["solo1", "group:2", "solo2"],
    );
    const g = out[1]!;
    assert.equal(g.kind, "group");
    if (g.kind === "group") {
      assert.equal(g.name, "bhutan travel club");
      assert.equal(g.checkOut, "2026-12-25");
      assert.deepEqual(g.statusCounts, { confirmed: 1, checked_in: 1 });
      assert.equal(g.roomsAssigned, 1);
    }
  });

  it("keeps a group with one visible room as a plain row", () => {
    const out = groupReservationEntries([stay({ id: "g1", groupId: G })]);
    assert.equal(out[0]!.kind, "stay");
  });

  it("never labels a group with its raw id", () => {
    assert.equal(groupDisplayName([{ groupName: null, agencyName: "Atlas" }], G), "Atlas");
    assert.equal(groupDisplayName([{ groupName: " ", agencyName: null }], G), "GRP-9FEAC0");
  });
});

describe("reservations-list", () => {
  it("flags checkout unpaid and counts follow-up", () => {
    const s = stay({ id: "a", status: "checked_out" });
    assert.equal(isCheckoutUnpaid(s, 1200), true);
    assert.equal(isCheckoutUnpaid(s, 0), false);
    assert.equal(
      countFollowUp([s, stay({ id: "b", status: "checked_in" })], { a: 100, b: 50 }),
      1,
    );
  });

  it("filters balance due and sorts by unpaid", () => {
    const stays = [
      stay({ id: "1", guestName: "A", confirmationNo: "PS-1" }),
      stay({ id: "2", guestName: "B", confirmationNo: "PS-2" }),
    ];
    const out = filterReservations({
      stays,
      balances: { "1": 0, "2": 500 },
      status: "all",
      source: "all",
      agent: "all",
      query: "",
      fromDate: "",
      toDate: "",
      moneyChip: "balance_due",
      sort: "balance",
    });
    assert.equal(out.length, 1);
    assert.equal(out[0]!.id, "2");
  });

  it("sums unpaid now for live stays only", () => {
    const stays = [
      stay({ id: "1", status: "checked_in" }),
      stay({ id: "2", status: "checked_out" }),
      stay({ id: "3", status: "confirmed" }),
    ];
    assert.equal(sumUnpaidNow(stays, { "1": 100, "2": 999, "3": 50 }), 150);
  });

  it("exports csv with balance columns", () => {
    const csv = reservationsToCsv(
      [stay({ id: "1", agencyName: "Soultrips", source: "agent" })],
      { "1": 200 },
      { "1": 800 },
    );
    assert.match(csv, /Conf,Guest,Status/);
    assert.match(csv, /Room,Occ,Source/);
    assert.match(csv, /Soultrips/);
    assert.match(csv, /200\.00/);
  });
});

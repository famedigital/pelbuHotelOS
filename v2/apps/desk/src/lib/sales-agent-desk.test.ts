import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSalesAgentRows,
  posOrderMatchesStay,
  posOrdersForStays,
  preferredStayForHub,
  salesStayMatchesAgent,
  salesBillStayMeta,
  stayForPosOrder,
  staysForSalesAgent,
  type SalesAgentRef,
  type SalesPosOrderSlice,
  type SalesStaySlice,
} from "./sales-agent-desk";

const club: SalesAgentRef = { id: "ag-club", name: "Bhutan Travel Club", code: "BTC" };
const silver: SalesAgentRef = { id: "ag-sil", name: "Bhutan Silverpine Tour & Treks", code: "BST" };

function stay(partial: Partial<SalesStaySlice> & Pick<SalesStaySlice, "id" | "guestName">): SalesStaySlice {
  return {
    confirmationNo: "CF-1",
    roomNumber: "204",
    checkIn: "2026-12-20",
    checkOut: "2026-12-24",
    status: "checked_in",
    agencyName: "Bhutan Travel Club",
    apiBookingId: "book-club",
    ...partial,
  };
}

function order(partial: Partial<SalesPosOrderSlice> & Pick<SalesPosOrderSlice, "id">): SalesPosOrderSlice {
  return {
    status: "settled",
    booking_id: "book-club",
    table_label: "204",
    sale_path: "room",
    business_date: "2026-12-22",
    tenders: "room_charge",
    ...partial,
  };
}

describe("sales-agent-desk", () => {
  it("matches stay by agent id or agency name", () => {
    assert.equal(
      salesStayMatchesAgent(stay({ id: "s1", guestName: "A", agentId: "ag-club", agencyName: null }), club),
      true,
    );
    assert.equal(salesStayMatchesAgent(stay({ id: "s1", guestName: "A" }), club), true);
    assert.equal(salesStayMatchesAgent(stay({ id: "s1", guestName: "A" }), silver), false);
  });

  it("lists this agent's stays in the sales range, in-house first", () => {
    const stays = [
      stay({ id: "out", guestName: "Left", status: "checked_out", checkIn: "2026-12-10", checkOut: "2026-12-12" }),
      stay({ id: "now", guestName: "In", status: "checked_in" }),
      stay({
        id: "other",
        guestName: "Else",
        agencyName: "Bhutan Silverpine Tour & Treks",
        apiBookingId: "book-sil",
      }),
    ];
    const mine = staysForSalesAgent(stays, club, "2026-12-01", "2026-12-31");
    assert.deepEqual(
      mine.map((s) => s.id),
      ["now", "out"],
    );
    assert.equal(preferredStayForHub(mine)?.id, "now");
  });

  it("links POS checks by booking id, then room charge fallback", () => {
    const room = stay({ id: "s1", guestName: "A" });
    assert.equal(posOrderMatchesStay(order({ id: "o1" }), room), true);
    assert.equal(
      posOrderMatchesStay(order({ id: "o2", booking_id: "other-book" }), room),
      false,
    );
    assert.equal(
      posOrderMatchesStay(
        order({ id: "o3", booking_id: null, table_label: "Rm 204", sale_path: "room" }),
        room,
      ),
      true,
    );
    assert.equal(
      posOrderMatchesStay(
        order({ id: "o4", booking_id: null, table_label: "12", sale_path: "table", tenders: "cash" }),
        room,
      ),
      false,
    );
  });

  it("collects agent POS bills and picks the stay for a check", () => {
    const stays = [stay({ id: "s1", guestName: "A" })];
    const orders = [
      order({ id: "mine" }),
      order({ id: "cash", booking_id: null, table_label: "Counter", sale_path: "counter", tenders: "cash" }),
    ];
    assert.deepEqual(
      posOrdersForStays(orders, stays).map((o) => o.id),
      ["mine"],
    );
    assert.equal(stayForPosOrder(orders[0]!, stays)?.id, "s1");
    assert.deepEqual(salesBillStayMeta(orders[0]!, stays), {
      stayId: "s1",
      roomNumber: "204",
      agentName: "Bhutan Travel Club",
      guestName: "A",
    });
  });

  it("sorts agents with in-house stays and POS bills first", () => {
    const rows = buildSalesAgentRows({
      agents: [silver, club],
      stays: [stay({ id: "s1", guestName: "A" })],
      orders: [order({ id: "o1" })],
      from: "2026-12-01",
      to: "2026-12-31",
      query: "",
    });
    assert.equal(rows[0]?.id, "ag-club");
    assert.equal(rows[0]?.inHouse, 1);
    assert.equal(rows[0]?.posBills, 1);
    assert.equal(rows[1]?.stays, 0);
  });
});

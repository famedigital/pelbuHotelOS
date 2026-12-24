import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildStayBillSections, inferPosPaperDept } from "./bill-sections.ts";
import type { FolioLine } from "./front-office-store.ts";

const stay = {
  guestName: "Karma",
  checkIn: "2026-12-20",
  checkOut: "2026-12-22",
  nationality: "BT",
  nights: 2,
};

function line(partial: Partial<FolioLine> & Pick<FolioLine, "id" | "kind" | "description">): FolioLine {
  return {
    postedAt: "2026-12-20T10:00:00.000Z",
    netAmount: 1000,
    scAmount: 100,
    bstAmount: 50,
    totalAmount: 1150,
    voided: false,
    stream: "personal",
    ...partial,
  };
}

describe("bill sections", () => {
  it("prints Room only when the stay has no F&B", () => {
    const sections = buildStayBillSections({
      stay,
      lines: [line({ id: "r1", kind: "room", description: "Deluxe · 2 nights" })],
    });
    assert.deepEqual(
      sections.map((s) => s.id),
      ["room"],
    );
    const room = sections[0];
    assert.equal(room?.id, "room");
    if (room?.id === "room") {
      assert.equal(room.roomRows[0]?.roomLabel, "—");
    }
  });

  it("prints room number with category on the room row", () => {
    const sections = buildStayBillSections({
      stay: { ...stay, roomNumber: "C1-101", roomCategory: "Cottage" },
      lines: [line({ id: "r1", kind: "room", description: "Cottage · 2 nights" })],
    });
    const room = sections[0];
    assert.equal(room?.id, "room");
    if (room?.id === "room") {
      assert.equal(room.roomRows[0]?.roomLabel, "C1-101 · Cottage");
    }
  });

  it("hides empty Bar / Cafe / Conference bars on a mixed room + food bill", () => {
    const sections = buildStayBillSections({
      stay,
      lines: [
        line({ id: "r1", kind: "room", description: "Room" }),
        line({ id: "f1", kind: "fb", description: "Dinner set", totalAmount: 800, netAmount: 700 }),
      ],
    });
    assert.deepEqual(
      sections.map((s) => s.id),
      ["room", "food"],
    );
  });

  it("splits POS bar and cafe items onto their own sections", () => {
    const sections = buildStayBillSections({
      stay,
      lines: [
        line({ id: "fb1", kind: "fb", description: "Restaurant", totalAmount: 500 }),
      ],
      fnbOrders: [
        {
          orderId: "o1",
          outletLabel: "Bar",
          salePath: "table",
          businessDate: "2026-12-21",
          settledAt: null,
          status: "settled",
          tender: "room_charge",
          folioLineId: "fb1",
          net: 400,
          total: 500,
          items: [
            { name: "Ara", qty: 2, netUnit: 150, lineNet: 300, voided: false, station: "bar", category: "bar" },
            { name: "Espresso", qty: 1, netUnit: 100, lineNet: 100, voided: false, station: "pass", category: "cafe" },
          ],
        },
      ],
    });
    assert.deepEqual(
      sections.map((s) => s.id),
      ["bar", "cafe"],
    );
  });

  it("picks the department paper for a till bill", () => {
    assert.equal(inferPosPaperDept([{ name: "Red wine", station: "bar", category: "bar" }]), "B");
    assert.equal(inferPosPaperDept([{ name: "Latte", station: "pass", category: "cafe" }]), "CA");
    assert.equal(inferPosPaperDept([{ name: "Hall lunch", category: "banquet" }], "Conference"), "CF");
  });
});

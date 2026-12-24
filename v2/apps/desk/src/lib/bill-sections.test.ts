import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  billGuestDetails,
  buildStayBillSections,
  inferPosPaperDept,
  stripStayRoomIndexSuffix,
} from "./bill-sections.ts";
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

  it("prints SGL for 1 adult and DBL for 2 adults on the room row", () => {
    const single = buildStayBillSections({
      stay: { ...stay, roomNumber: "201", roomCategory: "Deluxe", adults: 1 },
      lines: [line({ id: "r1", kind: "room", description: "Deluxe · 2 nights" })],
    });
    const dbl = buildStayBillSections({
      stay: { ...stay, roomNumber: "202", roomCategory: "Deluxe", adults: 2 },
      lines: [line({ id: "r2", kind: "room", description: "Deluxe · 2 nights" })],
    });
    const sglRoom = single[0];
    const dblRoom = dbl[0];
    assert.equal(sglRoom?.id, "room");
    assert.equal(dblRoom?.id, "room");
    if (sglRoom?.id === "room") {
      assert.equal(sglRoom.roomRows[0]?.roomLabel, "201 · Deluxe · SGL");
    }
    if (dblRoom?.id === "room") {
      assert.equal(dblRoom.roomRows[0]?.roomLabel, "202 · Deluxe · DBL");
    }
  });

  it("prints the party name once and drops Fast Book room indexes", () => {
    assert.equal(stripStayRoomIndexSuffix("ABTT260586 · #2"), "ABTT260586");
    assert.equal(
      billGuestDetails(["ABTT260586", "ABTT260586 · #2"]),
      "ABTT260586",
    );
    const sections = buildStayBillSections({
      stay: { ...stay, guestName: "ABTT260586 · #2", roomNumber: "C1-102", roomCategory: "Cottage" },
      lines: [line({ id: "r1", kind: "room", description: "Cottage · 2 nights" })],
    });
    const room = sections[0];
    assert.equal(room?.id, "room");
    if (room?.id === "room") {
      assert.equal(room.roomRows[0]?.name, "ABTT260586");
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

  it("prints MAP food as dinner nights and breakfast mornings", () => {
    const sections = buildStayBillSections({
      stay: { ...stay, pax: 4, mealRates: { breakfast: 300, lunch: 0, dinner: 500 } },
      lines: [
        line({ id: "m1", kind: "fb", description: "MAP meal plan · 2026-12-20", netAmount: 3200, totalAmount: 3680 }),
        line({ id: "m2", kind: "fb", description: "Meal plan MAP · 2026-12-21", netAmount: 3200, totalAmount: 3680 }),
      ],
    });
    const food = sections.find((s) => s.id === "food");
    assert.equal(food?.id, "food");
    if (food?.id === "food") {
      assert.deepEqual(
        food.items.map((row) => row.name),
        [
          "Breakfast × 4 pax × 300 × 2 mornings",
          "Dinner × 4 pax × 500 × 2 nights",
        ],
      );
      assert.equal(
        food.items.reduce((sum, row) => sum + row.amount, 0),
        7360,
      );
    }
  });

  it("picks the department paper for a till bill", () => {
    assert.equal(inferPosPaperDept([{ name: "Red wine", station: "bar", category: "bar" }]), "B");
    assert.equal(inferPosPaperDept([{ name: "Latte", station: "pass", category: "cafe" }]), "CA");
    assert.equal(inferPosPaperDept([{ name: "Hall lunch", category: "banquet" }], "Conference"), "CF");
  });
});

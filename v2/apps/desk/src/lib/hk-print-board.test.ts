import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildHkBoard, hkBoardCategory } from "./hk-print-board";

const D = "2026-12-23";

describe("hk-print-board", () => {
  it("puts each room in exactly one work category", () => {
    assert.equal(hkBoardCategory("ooo", undefined, D), "ooo");
    assert.equal(hkBoardCategory("clean", { status: "checked_in", checkIn: "2026-12-21", checkOut: D }, D), "departure");
    assert.equal(hkBoardCategory("clean", { status: "checked_in", checkIn: "2026-12-21", checkOut: "2026-12-25" }, D), "stayover");
    assert.equal(hkBoardCategory("clean", { status: "confirmed", checkIn: D, checkOut: "2026-12-24" }, D), "arrival");
    assert.equal(hkBoardCategory("dirty", undefined, D), "dirty");
    assert.equal(hkBoardCategory("inspected", undefined, D), "ready");
  });

  it("does not count occupied clean rooms as vacant ready", () => {
    const rooms = [
      { id: "a", number: "B1-101", hkStatus: "clean" },
      { id: "b", number: "C1-101", hkStatus: "clean" },
      { id: "c", number: "C1-102", hkStatus: "dirty" },
    ];
    const stays: Record<string, { status: string; checkIn: string; checkOut: string }> = {
      a: { status: "checked_in", checkIn: "2026-12-20", checkOut: "2026-12-26" },
    };
    const { groups, counts } = buildHkBoard(rooms, (id) => stays[id], D);
    assert.equal(counts.stayover, 1);
    assert.equal(counts.ready, 1);
    assert.equal(counts.dirty, 1);
    assert.deepEqual(
      groups.map((g) => g.category),
      ["dirty", "stayover", "ready"],
    );
  });

  it("sorts rooms naturally inside a group", () => {
    const rooms = ["C1-110", "C1-102", "B2-101"].map((n, i) => ({ id: String(i), number: n, hkStatus: "dirty" }));
    const { groups } = buildHkBoard(rooms, () => undefined, D);
    assert.deepEqual(groups[0]!.rooms.map((r) => r.number), ["B2-101", "C1-102", "C1-110"]);
  });
});

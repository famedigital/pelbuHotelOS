import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { predictNearbyPartySet, rankNearbyRooms } from "./nearby-party-rooms.ts";

const rooms = [
  { id: "rm-204", number: "204", floor: 2, hkStatus: "clean" },
  { id: "rm-205", number: "205", floor: 2, hkStatus: "inspected" },
  { id: "rm-208", number: "208", floor: 2, hkStatus: "clean" },
  { id: "rm-301", number: "301", floor: 3, hkStatus: "clean" },
];

describe("nearby party rooms", () => {
  it("ranks the room beside an already selected room first", () => {
    const ranked = rankNearbyRooms(rooms, [rooms[0]!], 3);
    assert.equal(ranked[0]?.room.number, "205");
    assert.equal(ranked[0]?.reason, "Next to 204");
    assert.equal(ranked[1]?.room.number, "208");
  });

  it("predicts a nearby set across empty slots", () => {
    const set = predictNearbyPartySet([
      { candidates: rooms },
      { candidates: rooms },
      { candidates: rooms },
    ]);
    assert.deepEqual(
      [...(set ?? [])].map((room) => room.number).sort(),
      ["204", "205", "208"],
    );
    assert.equal(set?.some((room) => room.number === "301"), false);
  });

  it("returns null when a slot has no free room", () => {
    assert.equal(predictNearbyPartySet([{ candidates: rooms }, { candidates: [] }]), null);
  });
});

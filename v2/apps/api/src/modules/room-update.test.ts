import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-a.js";

const PROPERTY = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const ROOM_A = "aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaaaa";
const ROOM_B = "bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbbbb";
const TYPE_DLX = "cccccccc-3333-4ccc-8ccc-cccccccccccc";
const TYPE_STE = "dddddddd-4444-4ddd-8ddd-dddddddddddd";
const TYPE_OTHER = "eeeeeeee-5555-4eee-8eee-eeeeeeeeeeee";

function ctx(propertyId = PROPERTY, role = "gm"): CommandContext {
  return {
    actor: { staffId: "staff-1", role, propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

type RoomAck = { id: string; number: string; floor: string | null; roomTypeId: string | null };
type TypeAck = { id: string; code: string; name: string; baseOccupancy: number };

async function updateRoom(input: Record<string, unknown>, c = ctx()) {
  const fn = commandHandlers.get("settings.updateRoom");
  assert.ok(fn, "settings.updateRoom registered");
  return (await fn(
    { propertyId: PROPERTY, idempotencyKey: crypto.randomUUID(), ...input },
    c,
  )) as CommandResult<RoomAck>;
}

async function updateRoomType(input: Record<string, unknown>, c = ctx()) {
  const fn = commandHandlers.get("settings.updateRoomType");
  assert.ok(fn, "settings.updateRoomType registered");
  return (await fn(
    { propertyId: PROPERTY, idempotencyKey: crypto.randomUUID(), ...input },
    c,
  )) as CommandResult<TypeAck>;
}

function room(id: string) {
  return store.rooms.find((r) => r.id === id);
}

function roomType(id: string) {
  return store.roomTypes.find((t) => t.id === id);
}

describe("settings.updateRoom (memory path)", () => {
  beforeEach(() => {
    store.rooms = store.rooms.filter((r) => r.propertyId !== PROPERTY && r.propertyId !== OTHER);
    store.roomTypes = store.roomTypes.filter((t) => t.propertyId !== PROPERTY && t.propertyId !== OTHER);
    store.assignments = store.assignments.filter((a) => a.propertyId !== PROPERTY && a.propertyId !== OTHER);
    store.ensureDemoProperty(PROPERTY);
    store.roomTypes.push(
      { id: TYPE_DLX, propertyId: PROPERTY, code: "DLX", name: "Deluxe", baseOccupancy: 2 },
      { id: TYPE_STE, propertyId: PROPERTY, code: "STE", name: "Suite", baseOccupancy: 3 },
      { id: TYPE_OTHER, propertyId: OTHER, code: "DLX", name: "Other Deluxe", baseOccupancy: 2 },
    );
    store.rooms.push(
      { id: ROOM_A, propertyId: PROPERTY, roomTypeId: TYPE_DLX, number: "B1-101", floor: "Block 1 · F1", hkStatus: "clean" },
      { id: ROOM_B, propertyId: PROPERTY, roomTypeId: TYPE_DLX, number: "B1-102", floor: "Block 1 · F1", hkStatus: "clean" },
    );
  });

  it("renames a room and moves its floor, keeping the same id", async () => {
    const res = await updateRoom({ roomId: ROOM_A, number: "101", floor: "Block 2 · F1" });
    assert.equal(res.ok, true);
    assert.equal(room(ROOM_A)?.number, "101");
    assert.equal(room(ROOM_A)?.floor, "Block 2 · F1");
    assert.equal(room(ROOM_A)?.roomTypeId, TYPE_DLX);
  });

  it("refuses a number another room already uses", async () => {
    const res = await updateRoom({ roomId: ROOM_A, number: "B1-102", floor: "Block 1 · F1" });
    assert.equal(res.ok, false);
    assert.equal(room(ROOM_A)?.number, "B1-101");
  });

  it("refuses a room from another property", async () => {
    const res = await updateRoom({ roomId: ROOM_A, number: "999", floor: null }, ctx(OTHER));
    assert.equal(res.ok, false);
    assert.equal(room(ROOM_A)?.number, "B1-101");
  });

  it("refuses staff without settings write", async () => {
    const res = await updateRoom({ roomId: ROOM_A, number: "777", floor: null }, ctx(PROPERTY, "housekeeping"));
    assert.equal(res.ok, false);
    assert.equal(room(ROOM_A)?.number, "B1-101");
  });

  it("rejects blank or odd room numbers", async () => {
    await assert.rejects(updateRoom({ roomId: ROOM_A, number: "  ", floor: null }));
    await assert.rejects(updateRoom({ roomId: ROOM_A, number: "#$%", floor: null }));
    assert.equal(room(ROOM_A)?.number, "B1-101");
  });

  it("moves an unassigned room to another category", async () => {
    const res = await updateRoom({
      roomId: ROOM_A,
      number: "B1-101",
      floor: "Block 1 · F1",
      roomTypeId: TYPE_STE,
    });
    assert.equal(res.ok, true);
    assert.equal(room(ROOM_A)?.roomTypeId, TYPE_STE);
  });

  it("refuses a category change while the room is assigned", async () => {
    store.assignments.push({
      id: crypto.randomUUID(),
      propertyId: PROPERTY,
      bookingLineId: crypto.randomUUID(),
      bookingId: crypto.randomUUID(),
      roomId: ROOM_A,
      stayDate: "2026-12-24",
      active: true,
    });
    const res = await updateRoom({
      roomId: ROOM_A,
      number: "B1-101",
      floor: "Block 1 · F1",
      roomTypeId: TYPE_STE,
    });
    assert.equal(res.ok, false);
    assert.equal(room(ROOM_A)?.roomTypeId, TYPE_DLX);
  });

  it("refuses a category from another property", async () => {
    const res = await updateRoom({
      roomId: ROOM_A,
      number: "B1-101",
      floor: "Block 1 · F1",
      roomTypeId: TYPE_OTHER,
    });
    assert.equal(res.ok, false);
    assert.equal(room(ROOM_A)?.roomTypeId, TYPE_DLX);
  });
});

describe("settings.updateRoomType (memory path)", () => {
  beforeEach(() => {
    store.roomTypes = store.roomTypes.filter((t) => t.propertyId !== PROPERTY && t.propertyId !== OTHER);
    store.ensureDemoProperty(PROPERTY);
    store.roomTypes.push(
      { id: TYPE_DLX, propertyId: PROPERTY, code: "DLX", name: "Deluxe", baseOccupancy: 2 },
      { id: TYPE_STE, propertyId: PROPERTY, code: "STE", name: "Suite", baseOccupancy: 3 },
    );
  });

  it("renames a category by id, including the code", async () => {
    const res = await updateRoomType({
      roomTypeId: TYPE_DLX,
      code: "dlx-k",
      name: "Deluxe King",
      baseOccupancy: 2,
    });
    assert.equal(res.ok, true);
    assert.equal(roomType(TYPE_DLX)?.code, "DLX_K");
    assert.equal(roomType(TYPE_DLX)?.name, "Deluxe King");
  });

  it("keeps an existing code when only the name changes", async () => {
    store.roomTypes.find((t) => t.id === TYPE_DLX)!.code = "deluxe_king";
    const res = await updateRoomType({
      roomTypeId: TYPE_DLX,
      code: "deluxe_king",
      name: "Deluxe King",
      baseOccupancy: 2,
    });
    assert.equal(res.ok, true);
    assert.equal(roomType(TYPE_DLX)?.code, "deluxe_king");
    assert.equal(roomType(TYPE_DLX)?.name, "Deluxe King");
    assert.equal(store.roomTypes.filter((t) => t.propertyId === PROPERTY).length, 2);
  });

  it("refuses a code another category already uses", async () => {
    const res = await updateRoomType({
      roomTypeId: TYPE_DLX,
      code: "STE",
      name: "Deluxe",
      baseOccupancy: 2,
    });
    assert.equal(res.ok, false);
    assert.equal(roomType(TYPE_DLX)?.code, "DLX");
  });

  it("refuses staff without settings write", async () => {
    const res = await updateRoomType(
      { roomTypeId: TYPE_DLX, code: "DLX", name: "Deluxe Twin", baseOccupancy: 2 },
      ctx(PROPERTY, "housekeeping"),
    );
    assert.equal(res.ok, false);
    assert.equal(roomType(TYPE_DLX)?.name, "Deluxe");
  });

  it("refuses a category from another property", async () => {
    const res = await updateRoomType(
      { roomTypeId: TYPE_DLX, code: "DLX", name: "Hijack", baseOccupancy: 2 },
      ctx(OTHER),
    );
    assert.equal(res.ok, false);
    assert.equal(roomType(TYPE_DLX)?.name, "Deluxe");
  });
});

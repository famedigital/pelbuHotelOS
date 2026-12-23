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

function ctx(propertyId = PROPERTY, role = "gm"): CommandContext {
  return {
    actor: { staffId: "staff-1", role, propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

type RoomAck = { id: string; number: string; floor: string | null };

async function updateRoom(input: Record<string, unknown>, c = ctx()) {
  const fn = commandHandlers.get("settings.updateRoom");
  assert.ok(fn, "settings.updateRoom registered");
  return (await fn(
    { propertyId: PROPERTY, idempotencyKey: crypto.randomUUID(), ...input },
    c,
  )) as CommandResult<RoomAck>;
}

function room(id: string) {
  return store.rooms.find((r) => r.id === id);
}

describe("settings.updateRoom (memory path)", () => {
  beforeEach(() => {
    store.rooms = store.rooms.filter((r) => r.propertyId !== PROPERTY && r.propertyId !== OTHER);
    store.ensureDemoProperty(PROPERTY);
    const roomTypeId = crypto.randomUUID();
    store.rooms.push(
      { id: ROOM_A, propertyId: PROPERTY, roomTypeId, number: "B1-101", floor: "Block 1 · F1", hkStatus: "clean" },
      { id: ROOM_B, propertyId: PROPERTY, roomTypeId, number: "B1-102", floor: "Block 1 · F1", hkStatus: "clean" },
    );
  });

  it("renames a room and moves its floor, keeping the same id", async () => {
    const res = await updateRoom({ roomId: ROOM_A, number: "101", floor: "Block 2 · F1" });
    assert.equal(res.ok, true);
    assert.equal(room(ROOM_A)?.number, "101");
    assert.equal(room(ROOM_A)?.floor, "Block 2 · F1");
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
});

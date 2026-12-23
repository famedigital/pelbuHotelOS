import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentRoomForLine } from "@hos-v2/db";
import type { CommandContext, CommandResult } from "../platform/command.js";
import { store } from "../platform/memory-store.js";
import { commandHandlers } from "./registry.js";
import "./wave-b.js";

function ctx(propertyId: string): CommandContext {
  return {
    actor: { staffId: "staff-1", role: "gm", propertyId, tenantId: propertyId },
    emit: () => undefined,
    audit: () => undefined,
  };
}

type AssignAck = {
  assigned: number;
  roomNumber: string;
  mode: string;
  fromDate: string;
  currentRoomId: string | null;
};

/** 3-night stay Dec 23–26 in room 101; business date Dec 24 when in-house. */
function seed(status: "checked_in" | "confirmed" = "checked_in") {
  const propertyId = crypto.randomUUID();
  store.ensureDemoProperty(propertyId).currentBusinessDate = "2026-12-24";
  const dlx = crypto.randomUUID();
  const ste = crypto.randomUUID();
  const r101 = crypto.randomUUID();
  const r102 = crypto.randomUUID();
  const s201 = crypto.randomUUID();
  store.rooms.push(
    { id: r101, propertyId, roomTypeId: dlx, number: "101", floor: "1", hkStatus: "clean" },
    { id: r102, propertyId, roomTypeId: dlx, number: "102", floor: "1", hkStatus: "clean" },
    { id: s201, propertyId, roomTypeId: ste, number: "201", floor: "2", hkStatus: "clean" },
  );
  const bookingId = crypto.randomUUID();
  const lineId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId,
    propertyId,
    confirmationNo: `R-${bookingId.slice(0, 6)}`,
    status,
    guestId: null,
    guestName: "Guest",
    groupId: null,
    checkIn: "2026-12-23",
    checkOut: "2026-12-26",
    source: "walk_in",
    billingMode: "standard",
    lines: [
      { id: lineId, bookingId, roomTypeId: dlx, ratePlanId: null, netAmount: 4000, mealPlan: "MAP", roomId: r101 },
    ],
  });
  for (const d of ["2026-12-23", "2026-12-24", "2026-12-25"]) {
    store.assignments.push({
      id: crypto.randomUUID(),
      propertyId,
      bookingLineId: lineId,
      bookingId,
      roomId: r101,
      stayDate: d,
      active: true,
    });
  }
  return { propertyId, bookingId, lineId, r101, r102, s201, ste };
}

async function assign(
  s: { propertyId: string; lineId: string },
  roomId: string,
  extra: Record<string, unknown> = {},
) {
  const fn = commandHandlers.get("stayview.assignRooms")!;
  return (await fn(
    {
      propertyId: s.propertyId,
      bookingLineId: s.lineId,
      roomId,
      mode: "move",
      idempotencyKey: crypto.randomUUID(),
      ...extra,
    },
    ctx(s.propertyId),
  )) as CommandResult<AssignAck>;
}

function roomsByNight(lineId: string) {
  return Object.fromEntries(
    store.assignments
      .filter((a) => a.bookingLineId === lineId && a.active)
      .sort((a, b) => a.stayDate.localeCompare(b.stayDate))
      .map((a) => [a.stayDate, a.roomId]),
  );
}

describe("stayview.assignRooms from a date", () => {
  it("moves only nights from the chosen date; earlier nights keep their room", async () => {
    const s = seed();
    const res = await assign(s, s.r102, { fromDate: "2026-12-25" });
    assert.ok(res.ok, res.ok ? "" : res.error);
    if (!res.ok) return;
    assert.equal(res.data.assigned, 1);
    assert.deepEqual(roomsByNight(s.lineId), {
      "2026-12-23": s.r101,
      "2026-12-24": s.r101,
      "2026-12-25": s.r102,
    });
    /* Guest sleeps in 101 tonight — the line stays on 101 until the move night. */
    assert.equal(res.data.currentRoomId, s.r101);
  });

  it("in-house move without a date starts tonight, never rewriting slept nights", async () => {
    const s = seed();
    const res = await assign(s, s.r102);
    assert.ok(res.ok, res.ok ? "" : res.error);
    if (!res.ok) return;
    assert.equal(res.data.fromDate, "2026-12-24");
    assert.equal(roomsByNight(s.lineId)["2026-12-23"], s.r101);
    assert.equal(roomsByNight(s.lineId)["2026-12-24"], s.r102);
    assert.equal(res.data.currentRoomId, s.r102);
  });

  it("allows a room-type change from a date (upgrade)", async () => {
    const s = seed();
    const res = await assign(s, s.s201, { fromDate: "2026-12-24", mode: "upgrade" });
    assert.ok(res.ok, res.ok ? "" : res.error);
    const line = store.bookings.find((b) => b.id === s.bookingId)!.lines[0]!;
    assert.equal(line.roomId, s.s201);
    assert.equal(line.roomTypeId, s.ste);
  });

  it("refuses a night already over, a date outside the stay, and a clash", async () => {
    const s = seed();
    const past = await assign(s, s.r102, { fromDate: "2026-12-23" });
    assert.equal(past.ok, false, "night 1 is already slept");
    const outside = await assign(s, s.r102, { fromDate: "2026-12-26" });
    assert.equal(outside.ok, false);
    assert.equal(roomsByNight(s.lineId)["2026-12-23"], s.r101);

    const other = seed();
    const blocker = await assign(other, s.r101, { fromDate: "2026-12-25" });
    assert.equal(blocker.ok, false, "room in another property is not found");
    store.assignments.push({
      id: crypto.randomUUID(),
      propertyId: s.propertyId,
      bookingLineId: crypto.randomUUID(),
      bookingId: crypto.randomUUID(),
      roomId: s.s201,
      stayDate: "2026-12-25",
      active: true,
    });
    const clash = await assign(s, s.s201, { fromDate: "2026-12-25", mode: "upgrade" });
    assert.equal(clash.ok, false);
  });

  it("a solo stay joins a party group on the same property only", async () => {
    const s = seed();
    const groupId = crypto.randomUUID();
    store.groups.push({ id: groupId, propertyId: s.propertyId, name: "Party", agentId: null });
    const fn = commandHandlers.get("reservations.joinGroup")!;
    const join = (propertyId: string, gid: string) =>
      fn(
        { propertyId, bookingId: s.bookingId, groupId: gid, idempotencyKey: crypto.randomUUID() },
        ctx(propertyId),
      ) as Promise<CommandResult<{ groupId: string }>>;

    const otherProp = seed();
    const foreignGroup = crypto.randomUUID();
    store.groups.push({ id: foreignGroup, propertyId: otherProp.propertyId, name: "X", agentId: null });
    assert.equal((await join(s.propertyId, foreignGroup)).ok, false);

    const ok = await join(s.propertyId, groupId);
    assert.ok(ok.ok, ok.ok ? "" : ok.error);
    assert.equal(store.bookings.find((b) => b.id === s.bookingId)!.groupId, groupId);
    assert.ok((await join(s.propertyId, groupId)).ok, "replay is fine");

    const second = crypto.randomUUID();
    store.groups.push({ id: second, propertyId: s.propertyId, name: "Other", agentId: null });
    assert.equal((await join(s.propertyId, second)).ok, false);
  });

  it("picks tonight's room, else the next night, else the last night", () => {
    const a = [
      { stayDate: "2026-12-25", roomId: "B" },
      { stayDate: "2026-12-23", roomId: "A" },
      { stayDate: "2026-12-24", roomId: "A" },
    ];
    assert.equal(currentRoomForLine(a, "2026-12-25"), "B");
    assert.equal(currentRoomForLine(a, "2026-12-24"), "A");
    assert.equal(currentRoomForLine(a, "2026-12-20"), "A");
    assert.equal(currentRoomForLine(a, "2026-12-30"), "B");
    assert.equal(currentRoomForLine([], "2026-12-24"), null);
  });
});

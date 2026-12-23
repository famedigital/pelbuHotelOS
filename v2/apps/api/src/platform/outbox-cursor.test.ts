import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryOutbox } from "./command.js";

const PID = "11111111-1111-4111-8111-111111111111";
const ev = { type: "stay.checked_in", aggregateType: "booking", aggregateId: "b1", payload: {} };

test("cursor from a previous API boot is clamped to head, so new events still flow", () => {
  const box = new MemoryOutbox();
  box.push(PID, ev);
  box.push(PID, ev);
  assert.equal(box.headSeq, 2);
  /* Desk saved cursor 5000 before the restart. */
  const resumed = box.clampCursor(5000);
  assert.equal(resumed, 2);
  box.push(PID, ev);
  const fresh = box.since({ propertyId: PID, afterSeq: resumed });
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0]!.seq, 3);
});

test("valid cursors pass through; junk becomes 0", () => {
  const box = new MemoryOutbox();
  for (let i = 0; i < 4; i++) box.push(PID, ev);
  assert.equal(box.clampCursor(3), 3);
  assert.equal(box.clampCursor(-1), 0);
  assert.equal(box.clampCursor(Number.NaN), 0);
});

test("each outbox instance (API boot) gets its own epoch", () => {
  assert.notEqual(new MemoryOutbox().epoch, new MemoryOutbox().epoch);
});

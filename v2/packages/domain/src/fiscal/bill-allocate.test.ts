import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fillOldestFirst,
  previewPartyVoucher,
  suggestApplyFill,
  validateBillAllocations,
} from "./bill-allocate.js";

test("suggestApplyFill caps at pending and remaining paid", () => {
  assert.equal(suggestApplyFill({ paid: 10000, pending: 4000, alreadyApplied: 0 }), 4000);
  assert.equal(suggestApplyFill({ paid: 10000, pending: 8000, alreadyApplied: 4000 }), 6000);
  assert.equal(suggestApplyFill({ paid: 5000, pending: 8000, alreadyApplied: 5000 }), 0);
});

test("validateBillAllocations splits one receipt across two bills with on-account leftover", () => {
  const r = validateBillAllocations({
    amount: 15000,
    allocations: [
      { targetId: "f1", amount: 6000 },
      { targetId: "f2", amount: 4000 },
    ],
    openPendingByTargetId: { f1: 6000, f2: 9000 },
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.allocated, 10000);
  assert.equal(r.onAccount, 5000);
});

test("validateBillAllocations merges duplicate targets and fails closed", () => {
  const merged = validateBillAllocations({
    amount: 5000,
    allocations: [
      { targetId: "f1", amount: 2000 },
      { targetId: "f1", amount: 1000 },
    ],
    openPendingByTargetId: new Map([["f1", 3000]]),
  });
  assert.equal(merged.ok, true);
  if (merged.ok) assert.deepEqual(merged.lines, [{ targetId: "f1", amount: 3000 }]);

  const over = validateBillAllocations({
    amount: 5000,
    allocations: [{ targetId: "f1", amount: 3500 }],
    openPendingByTargetId: { f1: 3000 },
  });
  assert.deepEqual(over, { ok: false, error: "Allocation exceeds bill pending" });

  const foreign = validateBillAllocations({
    amount: 5000,
    allocations: [{ targetId: "other", amount: 100 }],
    openPendingByTargetId: { f1: 3000 },
  });
  assert.deepEqual(foreign, { ok: false, error: "Bill is not open for this party" });

  const sum = validateBillAllocations({
    amount: 1000,
    allocations: [{ targetId: "f1", amount: 2000 }],
    openPendingByTargetId: { f1: 3000 },
  });
  assert.deepEqual(sum, { ok: false, error: "Allocations exceed payment amount" });
});

test("fillOldestFirst keeps pinned lines and fills the rest in order", () => {
  const lines = fillOldestFirst(
    10000,
    [
      { targetId: "old", pending: 3000 },
      { targetId: "mid", pending: 5000 },
      { targetId: "new", pending: 9000 },
    ],
    [{ targetId: "new", amount: 1000 }],
  );
  assert.deepEqual(lines, [
    { targetId: "new", amount: 2000 },
    { targetId: "old", amount: 3000 },
    { targetId: "mid", amount: 5000 },
  ]);
  const total = lines.reduce((s, l) => s + l.amount, 0);
  assert.equal(total, 10000);
});

test("previewPartyVoucher reports leftover and blocks over-apply", () => {
  const ok = previewPartyVoucher({
    outstanding: 15000,
    paid: 12000,
    applies: [
      { targetId: "f1", pending: 6000, apply: 6000 },
      { targetId: "f2", pending: 9000, apply: 4000 },
    ],
    allowOnAccount: true,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.onAccount, 2000);
  assert.equal(ok.balanceAfter, 5000);

  const strict = previewPartyVoucher({
    outstanding: 15000,
    paid: 12000,
    applies: [{ targetId: "f1", pending: 6000, apply: 6000 }],
    allowOnAccount: false,
  });
  assert.equal(strict.ok, false);

  const over = previewPartyVoucher({
    outstanding: 15000,
    paid: 12000,
    applies: [{ targetId: "f1", pending: 6000, apply: 7000 }],
    allowOnAccount: true,
  });
  assert.equal(over.ok, false);
  assert.equal(over.error, "Apply exceeds bill pending");
});

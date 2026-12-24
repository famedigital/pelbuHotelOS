import assert from "node:assert/strict";
import test from "node:test";
import { applyStatementOnAccount } from "./agent-statement-money";

test("on-account credit reduces statement due", () => {
  const r = applyStatementOnAccount(20_000, 5_000);
  assert.equal(r.onAccount, 5_000);
  assert.equal(r.applied, 5_000);
  assert.equal(r.netDue, 15_000);
  assert.equal(r.creditBalance, 0);
});

test("on-account above due leaves a credit balance", () => {
  const r = applyStatementOnAccount(12_750, 20_000);
  assert.equal(r.netDue, 0);
  assert.equal(r.creditBalance, 7_250);
});

test("zero on-account leaves due unchanged", () => {
  const r = applyStatementOnAccount(8_000, 0);
  assert.equal(r.netDue, 8_000);
  assert.equal(r.applied, 0);
});

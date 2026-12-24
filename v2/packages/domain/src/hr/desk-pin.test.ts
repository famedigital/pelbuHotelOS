import assert from "node:assert/strict";
import { test } from "node:test";
import { deskPinError } from "./desk-pin.js";

test("desk PIN must be 4 digits and match confirmation", () => {
  assert.equal(deskPinError("12"), "PIN must be exactly 4 digits");
  assert.equal(deskPinError("12ab"), "PIN must be exactly 4 digits");
  assert.equal(deskPinError("12345"), "PIN must be exactly 4 digits");
  assert.equal(deskPinError("4821", "4820"), "PIN confirmation does not match");
  assert.equal(deskPinError("4821", "4821"), null);
  assert.equal(deskPinError("4821"), null);
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  guestPreregOpenStatus,
  guestPreregPassportOk,
  isGuestPreregToken,
} from "./guest-prereg-token.js";

describe("guest prereg gates", () => {
  it("accepts capability tokens and rejects junk", () => {
    assert.equal(isGuestPreregToken("abc"), false);
    assert.equal(isGuestPreregToken("abcdefghijklmnopqrstuvwx"), true);
    assert.equal(isGuestPreregToken("tok/en with spaces????"), false);
  });

  it("requires a real passport / CID", () => {
    assert.equal(guestPreregPassportOk("A12"), false);
    assert.equal(guestPreregPassportOk("pending"), false);
    assert.equal(guestPreregPassportOk("PARTY:LEAD"), false);
    assert.equal(guestPreregPassportOk("B1234567"), true);
  });

  it("closes checked-out and cancelled stays", () => {
    assert.equal(guestPreregOpenStatus("confirmed"), true);
    assert.equal(guestPreregOpenStatus("checked_in"), true);
    assert.equal(guestPreregOpenStatus("checked_out"), false);
    assert.equal(guestPreregOpenStatus("cancelled"), false);
  });
});

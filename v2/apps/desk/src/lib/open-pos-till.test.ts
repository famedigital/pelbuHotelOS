import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POS_TILL_PATH, POS_TILL_WINDOW, posTillHref } from "./open-pos-till";

describe("open-pos-till", () => {
  it("uses bare query so desk chrome stays off", () => {
    assert.equal(POS_TILL_PATH, "/pos?bare=1");
    assert.equal(posTillHref(), "/pos?bare=1");
  });

  it("opens a named till window so the staff session can clone", () => {
    assert.equal(POS_TILL_WINDOW, "hos-pos-till");
  });
});

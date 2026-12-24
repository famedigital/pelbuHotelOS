import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fastBookAllowsUniformPartyRate } from "./fast-book-uniform.ts";

describe("fastBookAllowsUniformPartyRate", () => {
  it("hides uniform rate for a single room", () => {
    assert.equal(
      fastBookAllowsUniformPartyRate([{ typeCode: "deluxe_double" }]),
      false,
    );
  });

  it("hides uniform rate when every room is the same category", () => {
    assert.equal(
      fastBookAllowsUniformPartyRate([
        { typeCode: "deluxe_double" },
        { typeCode: "deluxe_double" },
      ]),
      false,
    );
  });

  it("allows uniform rate only for 2+ rooms in different categories", () => {
    assert.equal(
      fastBookAllowsUniformPartyRate([
        { typeCode: "deluxe_double" },
        { typeCode: "suite" },
      ]),
      true,
    );
  });
});

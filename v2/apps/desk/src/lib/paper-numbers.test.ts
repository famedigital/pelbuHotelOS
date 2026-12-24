import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatPaperDocNo,
  paperYear,
  serialFromStoredDoc,
  stayPaperDocNo,
} from "./paper-numbers.ts";

describe("paper numbers", () => {
  it("prints all-caps tenant / department / year / serial", () => {
    assert.equal(
      formatPaperDocNo({ tenant: "pc", dept: "R", year: 2026, serial: 42 }),
      "PC/R/2026/0042",
    );
    assert.equal(
      formatPaperDocNo({ tenant: "PS", dept: "CA", year: 2026, serial: 7 }),
      "PS/CA/2026/0007",
    );
    assert.equal(
      formatPaperDocNo({ tenant: "DH", dept: "CF", year: 2026, serial: 1570 }),
      "DH/CF/2026/1570",
    );
  });

  it("keeps the ledger serial digits and does not rewrite stored docs", () => {
    assert.equal(serialFromStoredDoc("PSFN00042"), 42);
    assert.equal(serialFromStoredDoc("PSINV00881 · not issued"), 881);
    assert.equal(serialFromStoredDoc("PSPSBN01041"), 1041);
    const stored = "PSFN00042";
    assert.equal(
      stayPaperDocNo({ storedDocNo: stored, issueDateIso: "2026-12-24", tenant: "PS" }),
      "PS/R/2026/0042",
    );
    assert.equal(stored, "PSFN00042");
  });

  it("reads the issue year from the paper date", () => {
    assert.equal(paperYear("2026-12-24"), 2026);
  });
});

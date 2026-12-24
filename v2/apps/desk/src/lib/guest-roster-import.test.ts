import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import {
  applyRosterImportToDrafts,
  matchRosterImport,
  parseRosterCsv,
  parseRosterWorkbook,
} from "./guest-roster-import";
import type { GuestDocsRowDraft } from "./guest-docs-drafts";

const stays = [
  { stayId: "s1", confirmationNo: "PS-2026-1201", roomNumber: "203", guestName: "Karma" },
  { stayId: "s2", confirmationNo: "PS-2026-1202", roomNumber: "204", guestName: "Pema" },
];

describe("guest roster import", () => {
  it("matches confirmation then room", () => {
    const rows = parseRosterCsv(
      "confirmation,room,guest name,passport,nationality\nPS-2026-1201,203,Karma Dorji,B1234567,Bhutan\n,204,Pema,C998877,India\n",
    );
    const result = matchRosterImport(rows, stays);
    assert.equal(result.matches.length, 2);
    assert.equal(result.matches[0]?.via, "confirmation");
    assert.equal(result.matches[1]?.via, "room");
    assert.equal(result.unmatched.length, 0);
  });

  it("skips short passports and unmatched rooms", () => {
    const rows = parseRosterCsv(
      "room,guest name,passport\n999,Ghost,B1234567\n203,Karma,AB\n",
    );
    const result = matchRosterImport(rows, stays);
    assert.equal(result.matches.length, 0);
    assert.equal(result.unmatched.length, 1);
    assert.equal(result.skipped.length, 1);
  });

  it("applies matched rows onto drafts without wiping blanks", () => {
    const drafts: GuestDocsRowDraft[] = [
      {
        stayId: "s1",
        guestName: "Karma",
        passportOrCid: "",
        nationality: "Bhutan",
        companionName: "",
        companionPassportOrCid: "",
        companionNationality: "",
      },
    ];
    const next = applyRosterImportToDrafts(drafts, [
      {
        stayId: "s1",
        via: "room",
        row: {
          confirmationNo: "",
          roomNumber: "203",
          guestName: "Karma Dorji",
          passportOrCid: "B1234567",
          nationality: "",
          companionName: "",
          companionPassportOrCid: "",
          companionNationality: "",
        },
      },
    ]);
    assert.equal(next[0]?.guestName, "Karma Dorji");
    assert.equal(next[0]?.passportOrCid, "B1234567");
    assert.equal(next[0]?.nationality, "Bhutan");
  });

  it("reads an xlsx sheet", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("roster");
    sheet.addRow(["room", "guest name", "passport"]);
    sheet.addRow(["203", "Karma", "B1234567"]);
    const buffer = await workbook.xlsx.writeBuffer();
    const rows = await parseRosterWorkbook(buffer as ArrayBuffer, "roster.xlsx");
    assert.equal(rows[0]?.passportOrCid, "B1234567");
    const matched = matchRosterImport(rows, stays);
    assert.equal(matched.matches[0]?.stayId, "s1");
  });
});

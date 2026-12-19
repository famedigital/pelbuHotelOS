import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  autoMatchBankLines,
  isAtmOrNonSaleCredit,
  isDrcGstDebit,
  scoreboardFromMatches,
} from "./bank-match.js";

describe("gst-bank-match", () => {
  it("flags ATM credits as other", () => {
    assert.equal(isAtmOrNonSaleCredit("627603230565/00502237/ATM TRF"), true);
  });

  it("flags DRC remittance debits", () => {
    assert.equal(
      isDrcGstDebit("FUNDTRF/DEPARTMENT OF REVENUE AND CUSTOMS/GST", "DRC GST"),
      true,
    );
  });

  it("matches credit by journal then amount+date; ATM → other; leftover → manual", () => {
    const sales = [
      {
        id: "sale-j",
        day: "2026-10-02",
        serial: "1653",
        totalNu: 1653,
        partyName: "Lhamo",
        journalRefs: ["126-784153674"],
        mop: "qr",
      },
      {
        id: "sale-amt",
        day: "2026-10-03",
        serial: "170",
        totalNu: 4687,
        partyName: "Karma Choki",
        journalRefs: [],
        mop: "qr",
      },
    ];
    const lines = [
      {
        id: "c1",
        txnDate: "2026-10-02",
        description: "QR … journal 126-784153674 mBoB",
        creditNu: 1653,
        debitNu: 0,
        category: "Uncategorized",
      },
      {
        id: "c2",
        txnDate: "2026-10-03",
        description: "FUNDTRF/KARMA CHOKI/…",
        creditNu: 4687,
        debitNu: 0,
        category: "Uncategorized",
      },
      {
        id: "c3",
        txnDate: "2026-10-03",
        description: "ATM TRF",
        creditNu: 79349,
        debitNu: 0,
        category: "Uncategorized",
      },
      {
        id: "c4",
        txnDate: "2026-10-05",
        description: "QR TSHERING TSHONGLA walk-in",
        creditNu: 4000,
        debitNu: 0,
        category: "Uncategorized",
      },
    ];
    const matches = autoMatchBankLines({ lines, sales, purchases: [] });
    assert.equal(matches.find((m) => m.id === "c1")?.matchStatus, "matched");
    assert.equal(matches.find((m) => m.id === "c1")?.matchMethod, "journal");
    assert.equal(matches.find((m) => m.id === "c2")?.matchStatus, "matched");
    assert.equal(matches.find((m) => m.id === "c3")?.matchStatus, "other");
    assert.equal(matches.find((m) => m.id === "c4")?.matchStatus, "manual");
    const board = scoreboardFromMatches(lines, matches);
    assert.equal(board.credits.matched.n, 2);
    assert.equal(board.credits.other.n, 1);
    assert.equal(board.credits.manual.n, 1);
  });

  it("matches purchase debit by amount and marks DRC separately", () => {
    const purchases = [
      {
        id: "pur-1",
        day: "2026-10-08",
        ref: "A003405",
        totalNu: 7880,
        supplier: "Natshog Store",
      },
    ];
    const lines = [
      {
        id: "d1",
        txnDate: "2026-10-08",
        description: "FUNDTRF/NATSHOG STORE/Roil",
        creditNu: 0,
        debitNu: 7940,
        category: "Purchase / supplier",
      },
      {
        id: "d2",
        txnDate: "2026-10-30",
        description: "DEPARTMENT OF REVENUE AND CUSTOMS",
        creditNu: 0,
        debitNu: 21227.09,
        category: "DRC GST",
      },
    ];
    const matches = autoMatchBankLines({ lines, sales: [], purchases });
    assert.equal(matches[0]?.matchStatus, "matched");
    assert.equal(matches[0]?.remarkCode, "supplier_pay");
    assert.equal(matches[1]?.remarkCode, "drc_gst");
    const board = scoreboardFromMatches(lines, matches);
    assert.ok(board.drcGstPaidNu > 20000);
  });
});

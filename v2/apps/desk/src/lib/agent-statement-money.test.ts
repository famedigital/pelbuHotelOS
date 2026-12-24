import assert from "node:assert/strict";
import test from "node:test";
import { applyStatementOnAccount, fiscalDocCoveredByStay } from "./agent-statement-money";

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

test("tax invoice already on a stay line is covered after a receipt", () => {
  const stays = [
    {
      id: "stay-1",
      confirmationNo: "PS-1001",
      folioNo: "SSFN-1",
      taxInvoiceNo: "PSBN-2026-00011",
      apiAgencyFolioId: "folio-ag-1",
    },
  ];
  const listed = new Set(["stay-1"]);
  assert.equal(
    fiscalDocCoveredByStay(
      { docNo: "PSBN-2026-00011", stayId: "stay-1", stayRef: "PS-1001", folioId: "folio-ag-1" },
      stays,
      listed,
    ),
    true,
  );
  assert.equal(
    fiscalDocCoveredByStay({ docNo: "PSBN-2026-00099", stayRef: "PS-OTHER" }, stays, listed),
    false,
  );
});
